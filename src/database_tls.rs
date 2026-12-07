//! Authenticated TLS for public CA certificates or an explicitly pinned peer.
//! Private Render Postgres uses a self-signed certificate without a DNS SAN.
//! Its exact certificate is provisioned through the authenticated control plane;
//! a changed, expired or unknown certificate fails closed.

use std::sync::Arc;
use rustls::{CertificateError, ClientConfig, DigitallySignedStruct, Error, SignatureScheme};
use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use rustls::pki_types::{CertificateDer, ServerName, UnixTime};
use sha2::{Digest, Sha256};
use tokio_postgres_rustls::MakeRustlsConnect;
use x509_cert::{Certificate, der::Decode};

fn parse_pin(value: &str) -> Result<[u8; 32], &'static str> {
    if value.len() != 64 || !value.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return Err("database_tls_certificate_pin_invalid");
    }
    let mut pin = [0; 32];
    for (index, byte) in pin.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&value[index * 2..index * 2 + 2], 16)
            .map_err(|_| "database_tls_certificate_pin_invalid")?;
    }
    Ok(pin)
}

#[derive(Debug)]
struct PinnedCertificate {
    sha256: [u8; 32],
    provider: Arc<rustls::crypto::CryptoProvider>,
}

impl ServerCertVerifier for PinnedCertificate {
    fn verify_server_cert(
        &self, certificate: &CertificateDer<'_>, _intermediates: &[CertificateDer<'_>],
        _server_name: &ServerName<'_>, _ocsp_response: &[u8], now: UnixTime,
    ) -> Result<ServerCertVerified, Error> {
        // The provisioned DER fingerprint is this peer's explicit identity.
        // Certificate rotation requires another trusted provisioning step.
        if Sha256::digest(certificate.as_ref()).as_slice() != self.sha256 {
            return Err(Error::InvalidCertificate(CertificateError::ApplicationVerificationFailure));
        }
        let parsed = Certificate::from_der(certificate.as_ref())
            .map_err(|_| Error::InvalidCertificate(CertificateError::BadEncoding))?;
        let validity = parsed.tbs_certificate.validity;
        if now.as_secs() < validity.not_before.to_unix_duration().as_secs() {
            return Err(Error::InvalidCertificate(CertificateError::NotValidYet));
        }
        if now.as_secs() > validity.not_after.to_unix_duration().as_secs() {
            return Err(Error::InvalidCertificate(CertificateError::Expired));
        }
        Ok(ServerCertVerified::assertion())
    }

    fn verify_tls12_signature(&self, message: &[u8], certificate: &CertificateDer<'_>, signature: &DigitallySignedStruct)
        -> Result<HandshakeSignatureValid, Error> {
        rustls::crypto::verify_tls12_signature(message, certificate, signature, &self.provider.signature_verification_algorithms)
    }

    fn verify_tls13_signature(&self, message: &[u8], certificate: &CertificateDer<'_>, signature: &DigitallySignedStruct)
        -> Result<HandshakeSignatureValid, Error> {
        rustls::crypto::verify_tls13_signature(message, certificate, signature, &self.provider.signature_verification_algorithms)
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        self.provider.signature_verification_algorithms.supported_schemes()
    }
}

pub(crate) fn connector(pin: Option<&str>) -> Result<MakeRustlsConnect, &'static str> {
    let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
    let Some(pin) = pin else { return Ok(MakeRustlsConnect::with_webpki_roots()); };
    let provider = Arc::new(rustls::crypto::aws_lc_rs::default_provider());
    let verifier = PinnedCertificate { sha256: parse_pin(pin)?, provider: provider.clone() };
    let config = ClientConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions().map_err(|_| "database_tls_protocols_unavailable")?
        .dangerous().with_custom_certificate_verifier(Arc::new(verifier))
        .with_no_client_auth();
    Ok(MakeRustlsConnect::new(config))
}

#[cfg(test)]
mod tests {
    use super::*;
    use rcgen::{CertificateParams, KeyPair, date_time_ymd};
    use std::time::Duration;

    fn certificate() -> CertificateDer<'static> {
        let mut parameters = CertificateParams::new(Vec::<String>::new()).unwrap();
        parameters.not_before = date_time_ymd(2020, 1, 1);
        parameters.not_after = date_time_ymd(2030, 1, 1);
        parameters.self_signed(&KeyPair::generate().unwrap()).unwrap().der().clone()
    }

    fn verifier(certificate: &CertificateDer<'_>) -> PinnedCertificate {
        PinnedCertificate { sha256: Sha256::digest(certificate.as_ref()).into(),
            provider: Arc::new(rustls::crypto::aws_lc_rs::default_provider()) }
    }

    #[test]
    fn pinned_peer_accepts_only_the_exact_provisioned_certificate() {
        let certificate = certificate();
        let verifier = verifier(&certificate);
        let name = ServerName::try_from("private-database.test").unwrap();
        let now = UnixTime::since_unix_epoch(Duration::from_secs(1_800_000_000));
        assert!(verifier.verify_server_cert(&certificate, &[], &name, &[], now).is_ok());
        let other = super::tests::certificate();
        assert!(verifier.verify_server_cert(&other, &[], &name, &[], now).is_err());
        assert!(verifier.verify_server_cert(&CertificateDer::from(vec![0; 8]), &[], &name, &[], now).is_err());
    }

    #[test]
    fn matching_pin_does_not_accept_expired_or_future_certificates() {
        let certificate = certificate();
        let verifier = verifier(&certificate);
        let name = ServerName::try_from("private-database.test").unwrap();
        for seconds in [0, 2_000_000_000] {
            assert!(verifier.verify_server_cert(&certificate, &[], &name, &[],
                UnixTime::since_unix_epoch(Duration::from_secs(seconds))).is_err());
        }
    }

    #[test]
    fn explicit_pin_configuration_is_strict_and_public_ca_mode_remains_available() {
        assert!(connector(None).is_ok());
        assert!(connector(Some(&"ab".repeat(32))).is_ok());
        for invalid in ["", "ab", &"g".repeat(64), &format!(" {}", "ab".repeat(32))] {
            assert!(connector(Some(invalid)).is_err());
        }
    }

    #[tokio::test]
    async fn tls_handshake_authenticates_the_pinned_server_and_rejects_untrusted_peers() {
        use rustls::{ServerConfig, pki_types::PrivatePkcs8KeyDer};
        use tokio::net::{TcpListener, TcpStream};
        use tokio_postgres::tls::{MakeTlsConnect, TlsConnect};

        let key = KeyPair::generate().unwrap();
        let mut parameters = CertificateParams::new(Vec::<String>::new()).unwrap();
        parameters.not_before = date_time_ymd(2020, 1, 1);
        parameters.not_after = date_time_ymd(2040, 1, 1);
        let certificate = parameters.self_signed(&key).unwrap();
        let pin = format!("{:x}", Sha256::digest(certificate.der().as_ref()));
        let server = ServerConfig::builder_with_provider(Arc::new(rustls::crypto::aws_lc_rs::default_provider()))
            .with_safe_default_protocol_versions().unwrap().with_no_client_auth()
            .with_single_cert(vec![certificate.der().clone()], PrivatePkcs8KeyDer::from(key.serialize_der()).into()).unwrap();
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let task = tokio::spawn(async move {
            let acceptor = tokio_rustls::TlsAcceptor::from(Arc::new(server));
            for _ in 0..3 {
                let (stream, _) = listener.accept().await.unwrap();
                let _ = acceptor.accept(stream).await;
            }
        });
        // The test certificate intentionally has no DNS SAN, like private
        // Render Postgres. Authentication comes from its explicit peer pin.
        for (pin, expected) in [(Some(pin), true), (Some("00".repeat(32)), false), (None, false)] {
            let mut make = connector(pin.as_deref()).unwrap();
            let tls = MakeTlsConnect::<TcpStream>::make_tls_connect(&mut make, "private-database.test").unwrap();
            let stream = TcpStream::connect(address).await.unwrap();
            let result = tokio::time::timeout(Duration::from_secs(5), tls.connect(stream)).await.unwrap();
            assert_eq!(result.is_ok(), expected);
        }
        task.await.unwrap();
    }
}

-- Private aggregate attempt budget; never an address or message history.
CREATE TABLE uec.community_email_send_budget (
 period TEXT NOT NULL CHECK(period IN ('day','month')),
 starts_on DATE NOT NULL,
 attempts BIGINT NOT NULL DEFAULT 0 CHECK(attempts>=0),
 PRIMARY KEY(period,starts_on)
);
REVOKE ALL ON uec.community_email_send_budget FROM PUBLIC;
COMMENT ON TABLE uec.community_email_send_budget IS 'Private aggregate UTC sending-attempt budgets. Provider retries count conservatively; no recipients or payloads.';

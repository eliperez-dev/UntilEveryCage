//! Reviewed public versions are independent of private intake and dataset releases.
//! Replies use private intake and the same explicit moderator-publication boundary.
use super::*;

pub(super) fn routes() -> Router<ApiState> {
    Router::new()
        .route("/api/community/contributions", get(list))
        .route(
            "/api/community/contributions/{contribution_id}",
            get(detail),
        )
        .route("/api/community/contributions/{contribution_id}/replies", get(replies))
        .route(
            "/api/private/community/submissions/{submission_id}/publish",
            post(publish).layer(DefaultBodyLimit::max(32 * 1024)),
        )
}

#[derive(Deserialize,Serialize)]
#[serde(deny_unknown_fields)]
struct PublicationInput {
    request_id: Option<Uuid>,
    expected_review_token: Option<String>,
    #[serde(default)]
    privacy_checked: bool,
    #[serde(default)]
    public_posting_approved: bool,
    title: String,
    body: String,
    source_urls: Vec<String>,
    observed_on: Option<String>,
    review_outcome: String,
    review_summary: String,
    target_release_id: Option<String>,
    facility_name: Option<String>,
    country_code: Option<String>,
    locality: Option<String>,
    public_username: Option<String>,
}

fn validate_publication(input: &PublicationInput) -> Result<(), &'static str> {
    if input.public_username.as_ref().is_some_and(|s| !valid_public_username(s)) {
        return Err("public username must be between one and forty characters without control characters");
    }
    if input.facility_name.as_ref().is_some_and(|s| s.trim().is_empty() || s.len() > 160)
        || input.locality.as_ref().is_some_and(|s| s.trim().is_empty() || s.len() > 160)
        || input.country_code.as_ref().is_some_and(|s| !ISO_3166_ALPHA2.split_whitespace().any(|code| code == s)) {
        return Err("public facility details are invalid");
    }
    for (text, max) in [
        (&input.title, 160),
        (&input.body, 8000),
        (&input.review_summary, 2000),
    ] {
        if text.trim().is_empty() || text.len() > max || text.contains('\0') {
            return Err(
                "a title, public explanation and scoped review summary are required within their limits",
            );
        }
    }
    if input.source_urls.len() > 8 || input.source_urls.iter().any(|s| !valid_url(s)) {
        return Err("supply at most eight complete source links without embedded credentials");
    }
    if !["corroborated", "inconclusive", "disputed", "not_applicable"].contains(&input.review_outcome.as_str()) {
        return Err("record a supported factual review outcome");
    }
    if input
        .observed_on
        .as_ref()
        .is_some_and(|s| NaiveDate::parse_from_str(s, "%Y-%m-%d").is_err())
    {
        return Err("observation date is invalid");
    }
    if input.target_release_id.as_ref().is_some_and(|s| {
        s.is_empty()
            || s.len() > 160
            || !s
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
    }) {
        return Err("target release is invalid");
    }
    Ok(())
}

async fn publish(
    State(api):State<ApiState>,Extension(cs):Extension<CommunityState>,headers:HeaderMap,
    path:Result<Path<Uuid>,PathRejection>,body:Result<Json<PublicationInput>,JsonRejection>,
)->Response {
    if !cs.config.enabled{return disabled()}
    let Some(actor)=operator_identity(&cs.config,&headers) else{return disabled()};
    let (Ok(Path(id)),Ok(Json(input)))=(path,body) else{return bad("publication request is invalid")};
    if let Err(message)=validate_publication(&input){return bad(message)}
    let Some(request_id)=input.request_id else{return bad("an approval request ID is required")};
    if !input.privacy_checked || !input.public_posting_approved{return bad("privacy review and public posting approval must both be confirmed")}
    if input.expected_review_token.as_deref().is_some_and(|s|!revisions::valid_token(s)){return bad("review token is invalid")}
    let fingerprint=match serde_json::to_vec(&input){Ok(value)=>digest(&value),Err(_)=>return unavailable()};
    let operator_key=actor.id.as_ref().map(|id|format!("named:{id}")).unwrap_or_else(||"legacy".into());
    let Ok(mut client)=pool(&api).await else{return unavailable()};
    let Ok(tx)=client.transaction().await else{return unavailable()};
    let row=tx.query_opt("SELECT kind,status,claim::text,moderator_operator_id FROM uec.community_submissions WHERE submission_id=$1",&[&id]).await;
    let row=match row{Ok(Some(row))=>row,Ok(None)=>return receipt_not_found(),Err(_)=>return unavailable()};
    // A non-posting credential must not gain staff authorship indirectly by
    // replacing or publishing the body of an existing moderator draft.
    if row.get::<_,Option<String>>(3).is_some() && !actor.posting_enabled {return disabled()}
    let claim:Value=serde_json::from_str(row.get::<_,&str>(2)).unwrap_or(Value::Null);
    let kind:&str=row.get(0);
    if !matches!(kind,"facility"|"evidence"|"general"|"reply") || !matches!(row.get::<_,&str>(1),"received"|"held"|"screened"|"rejected"|"published") || claim["publication_consent"]!=true {
        return bad("only retained public contributions with publication permission may be approved")
    }
    if (kind=="general") != (input.review_outcome=="not_applicable") {return bad("general posts use content review; evidence outcomes apply to other contributions")}
    let target=claim["target_record_id"].as_str().and_then(|s|Uuid::parse_str(s).ok());
    if kind=="evidence"&&target.is_none(){return bad("submission must identify an existing public facility")}
    // Parent before reply intake, matching exceptional topic-removal lock order.
    let parent=if kind=="reply" {
        let parent_id=claim["parent_contribution_id"].as_str().and_then(|s|Uuid::parse_str(s).ok());
        let parent=match tx.query_opt(ELIGIBLE_ROOT,&[&parent_id]).await {Ok(Some(parent))=>parent,Ok(None)=>return revisions::conflict(),Err(_)=>return unavailable()};
        match references::available(&api,parent.get(1),parent.get(2)).await {
            Ok(true)=>{},Ok(false)=>return revisions::conflict(),Err(())=>return unavailable(),
        }
        if input.body.len()>2000 || !input.source_urls.is_empty() || input.target_release_id.is_some() || input.facility_name.is_some() || input.country_code.is_some() || input.locality.is_some() || input.observed_on.is_some(){return bad("replies publish text only within their existing thread")}
        Some((parent_id,parent))
    }else{None};
    let parent_id=parent.as_ref().and_then(|(id,_)|*id);
    let locked=tx.query_opt("SELECT status,claim::text FROM uec.community_submissions WHERE submission_id=$1 FOR UPDATE",&[&id]).await;
    let locked=match locked{Ok(Some(row))=>row,Ok(None)=>return receipt_not_found(),Err(_)=>return unavailable()};
    if locked.get::<_,&str>(1)!=row.get::<_,&str>(2){return revisions::conflict()}
    let actual=match revisions::current_token(&tx,id).await{Ok(value)=>value,Err(_)=>return unavailable()};
    let replay=tx.query_opt("SELECT c.contribution_id,v.version,v.approval_request_sha256,v.approval_operator_key,c.current_version,c.state,c.parent_contribution_id,uec.community_contribution_retained(c.contribution_id),c.target_facility_id,c.target_source_record_id FROM uec.community_contributions c JOIN uec.community_contribution_versions v ON v.contribution_id=c.contribution_id WHERE c.submission_id=$1 AND v.approval_request_id=$2",&[&id,&request_id]).await;
    match replay {
        Ok(Some(previous))=>{
            if previous.get::<_,&str>(2)!=fingerprint || previous.get::<_,&str>(3)!=operator_key{return revisions::request_conflict()}
            if locked.get::<_,&str>(0)!="published" || previous.get::<_,i32>(1)!=previous.get::<_,i32>(4) || previous.get::<_,&str>(5)!="published" || !previous.get::<_,bool>(7){return revisions::conflict()}
            match references::available(&api,previous.get(8),previous.get(9)).await {Ok(true)=>{},Ok(false)=>return revisions::conflict(),Err(())=>return unavailable()}
            let contribution:Uuid=previous.get(0);let version:i32=previous.get(1);let parent:Option<Uuid>=previous.get(6);
            if tx.commit().await.is_err(){return unavailable()}
            return Json(json!({"contribution_id":contribution,"version":version,"public_url":format!("#/community/contributions/{}",parent.unwrap_or(contribution)),"review_token":actual})).into_response()
        }
        Ok(None)=>{},Err(_)=>return unavailable()
    }
    if let Err(response)=revisions::check(input.expected_review_token.as_deref(),&actual){return response}
    if !matches!(locked.get::<_,&str>(0),"received"|"held"|"screened"|"rejected"|"published"){return revisions::conflict()}
    let (target,source,release)=if let Some((_,parent))=parent {
        (parent.get::<_,Option<Uuid>>(1),parent.get::<_,Option<Uuid>>(2),parent.get::<_,Option<String>>(3))
    }else if kind=="evidence" {
        let target_row=references::lookup(&api,target.unwrap(),None,input.target_release_id.as_deref()).await;
        let target_row=match target_row{Ok(Some(row))=>row,Ok(None)=>return bad("target facility is unavailable in an eligible public release"),Err(())=>return unavailable()};
        (target,Some(target_row.source),Some(target_row.release))
    }else if kind=="general" {
        if input.facility_name.is_some() || input.locality.is_some() || input.target_release_id.is_some() || input.observed_on.is_some(){return bad("general posts have no facility or observation fields")}
        (None,None,None)
    }else {
        if !nonblank(&input.facility_name,160)||input.target_release_id.is_some(){return bad("new facility posts require a public facility name and no dataset release")}
        (None,None,None)
    };
    let existing=match tx.query_opt("SELECT contribution_id,current_version,target_source_record_id,state FROM uec.community_contributions WHERE submission_id=$1",&[&id]).await{Ok(value)=>value,Err(_)=>return unavailable()};
    let (contribution,version)=if let Some(existing)=existing{
        if existing.get::<_,&str>(3)=="withdrawn"||existing.get::<_,Option<Uuid>>(2)!=source{return bad("withdrawn contributions or changed source associations require a new submission")}
        (existing.get::<_,Uuid>(0),existing.get::<_,i32>(1)+1)
    }else{(Uuid::new_v4(),1)};
    let sources=match serde_json::to_string(&input.source_urls){Ok(value)=>value,Err(_)=>return unavailable()};
    let observed=input.observed_on.as_ref().and_then(|s|NaiveDate::parse_from_str(s,"%Y-%m-%d").ok());
    let facility_name=if kind=="facility"{input.facility_name.as_deref().map(str::trim)}else{None};
    let country=if matches!(kind,"facility"|"general"){input.country_code.as_deref()}else{None};
    let locality=if kind=="facility"{input.locality.as_deref().map(str::trim)}else{None};
    let username=input.public_username.as_deref().map(str::trim);
    // Screening and publication commit together: failures leave the prior public
    // version and its visibility intact, with no partial audit/email delivery.
    if tx.execute("INSERT INTO uec.community_contributions(contribution_id,submission_id,target_facility_id,target_source_record_id,target_release_id,state,current_version,post_kind,parent_contribution_id) VALUES($1,$2,$3,$4,$5,'published',$6,$7,$8) ON CONFLICT(submission_id) DO UPDATE SET current_version=$6,target_release_id=$5,state='published'",&[&contribution,&id,&target,&source,&release,&version,&kind,&parent_id]).await.is_err(){return unavailable()}
    if tx.execute("INSERT INTO uec.community_contribution_versions(contribution_id,version,title,body,source_urls,observed_on,review_outcome,review_summary,facility_name,country_code,locality,public_username,approval_request_id,approval_request_sha256,approval_operator_key) VALUES($1,$2,$3,$4,$5::text::jsonb,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)",&[&contribution,&version,&input.title.trim(),&input.body.trim(),&sources,&observed,&input.review_outcome,&input.review_summary.trim(),&facility_name,&country,&locality,&username,&request_id,&fingerprint,&operator_key]).await.is_err(){return unavailable()}
    if record_operator_event(&tx,id,"screen","eligible",None,None,&actor).await.is_err()
        ||record_operator_event(&tx,id,"publish_contribution","eligible",None,None,&actor).await.is_err()
        ||tx.execute("UPDATE uec.community_submissions SET status='published',updated_at=clock_timestamp() WHERE submission_id=$1",&[&id]).await.is_err(){return unavailable()}
    if cs.config.email.is_some(){if let Some(message)=email::status_message("published"){if email::enqueue(&tx,Uuid::new_v4(),id,"status_update",Some(message)).await.is_err(){return unavailable()}}}
    if cs.config.subscriptions_enabled && subscriptions::published(&tx,id,contribution,parent_id,version).await.is_err() { return unavailable(); }
    let review_token=match revisions::current_token(&tx,id).await{Ok(value)=>value,Err(_)=>return unavailable()};
    if tx.commit().await.is_err(){return unavailable()}
    if let Some(config)=&cs.config.email{config.wake_worker()}
    Json(json!({"contribution_id":contribution,"version":version,"public_url":format!("#/community/contributions/{}",parent_id.unwrap_or(contribution)),"review_token":review_token})).into_response()
}
#[derive(Default, Deserialize)]
#[serde(deny_unknown_fields)]
struct BrowseQuery {
    facility_id: Option<Uuid>,
    release_id: Option<String>,
    country: Option<String>,
    countries: Option<String>,
    types: Option<String>,
    sort: Option<String>,
    limit: Option<i64>,
    // The opaque cursor carries only a public timestamp and contribution ID.
    before: Option<String>,
}

// Only these deliberately approved version fields cross the public boundary.
// Private moderation state is queried here. Live source metadata and privacy
// eligibility are supplied separately by the serving pool before serialization.
const PUBLIC_FROM: &str = "FROM uec.community_contributions c
 JOIN uec.community_contribution_versions v ON v.contribution_id=c.contribution_id AND v.version=c.current_version
 JOIN uec.community_submissions s ON s.submission_id=c.submission_id AND s.status='published'
 LEFT JOIN uec.community_contributions parent ON parent.contribution_id=c.parent_contribution_id
 LEFT JOIN uec.community_contribution_versions pv ON pv.contribution_id=parent.contribution_id AND pv.version=parent.current_version
 WHERE uec.community_contribution_retained(c.contribution_id) AND ($2::text IS NULL OR c.target_facility_id IS NOT NULL)";
const PUBLIC_FIELDS: &str = "c.contribution_id,c.current_version,c.published_at,v.title,v.body,v.source_urls::text,v.observed_on,v.review_outcome,v.review_summary,v.reviewer_role,v.reviewed_at,c.target_facility_id,COALESCE(v.facility_name,pv.facility_name),COALESCE(v.country_code,pv.country_code),COALESCE(v.locality,pv.locality),c.target_release_id,c.post_kind,v.public_username,c.parent_contribution_id,(SELECT count(*) FROM uec.community_contributions reply WHERE reply.parent_contribution_id=c.contribution_id AND uec.community_contribution_retained(reply.contribution_id)),COALESCE(parent.replies_closed,c.replies_closed),c.target_source_record_id,(s.moderator_operator_id IS NOT NULL)";

pub(super) const ELIGIBLE_ROOT: &str = "SELECT post_kind,target_facility_id,target_source_record_id,target_release_id,replies_closed FROM uec.community_contributions WHERE contribution_id=$1 AND state='published' AND parent_contribution_id IS NULL AND uec.community_contribution_retained(contribution_id) FOR SHARE";

fn public_row(row: &tokio_postgres::Row) -> Value {
    let sources: String = row.get(5);
    json!({
        "contribution_id": row.get::<_, Uuid>(0), "version": row.get::<_, i32>(1),
        "published_at": row.get::<_, chrono::DateTime<Utc>>(2),
        "title": row.get::<_, String>(3), "body": row.get::<_, String>(4),
        "source_urls": serde_json::from_str::<Value>(&sources).unwrap_or(json!([])),
        "observed_on": row.get::<_, Option<NaiveDate>>(6), "review_outcome": row.get::<_, String>(7),
        "review_summary": row.get::<_, String>(8), "reviewer_role": row.get::<_, String>(9),
        "reviewed_at": row.get::<_, chrono::DateTime<Utc>>(10),
        "facility_id": row.get::<_, Option<Uuid>>(11), "facility_name": row.get::<_, Option<String>>(12),
        "country_code": row.get::<_, Option<String>>(13), "locality": row.get::<_, Option<String>>(14),
        "release_id": row.get::<_, Option<String>>(15), "kind": row.get::<_, String>(16), "origin": "community-submitted",
        "public_username": row.get::<_, Option<String>>(17), "parent_contribution_id": row.get::<_, Option<Uuid>>(18), "reply_count": row.get::<_, i64>(19),
        "replies_closed":row.get::<_,bool>(20),
        "author_role":if row.get::<_,bool>(22) {"moderator"} else {"community"},
        "publication_status": "moderator-approved", "factual_review_status": if row.get::<_,&str>(16)=="general" {"not-applicable"} else {"project-reviewed"},
        "dataset_approval": "separate"
    })
}

async fn public_rows(api: &ApiState, rows: &[tokio_postgres::Row], release: Option<&str>) -> Result<Vec<Value>, ()> {
    let anchors: Vec<_> = rows.iter().filter_map(|row| Some((row.get::<_,Option<Uuid>>(11)?,row.get::<_,Option<Uuid>>(21)?))).collect();
    let references = references::batch(api,&anchors,release).await?;
    Ok(rows.iter().filter_map(|row| {
        let mut item=public_row(row);
        match (row.get::<_,Option<Uuid>>(11),row.get::<_,Option<Uuid>>(21)) {
            (Some(facility),Some(source))=>{
                let reference=references.get(&(facility,source))?;
                item["facility_name"]=json!(reference.name);item["country_code"]=json!(reference.country);
                item["locality"]=json!(reference.locality);item["release_id"]=json!(reference.release);
            }
            (None,None) if release.is_none()=>{},
            _=>return None,
        }
        Some(item)
    }).collect())
}

async fn facility_contribution_total(
    api: &ApiState,
    client: &deadpool_postgres::Client,
    facility: Uuid,
    release: &Option<String>,
    types: &[&str],
    countries: &[&str],
) -> Result<i64, ()> {
    let sql = format!(
        "SELECT c.target_source_record_id,count(*) {PUBLIC_FROM} AND c.parent_contribution_id IS NULL AND c.target_facility_id=$1 AND c.target_source_record_id IS NOT NULL AND (cardinality($3::text[])=0 OR c.post_kind=ANY($3)) GROUP BY c.target_source_record_id"
    );
    let counts = client.query(&sql, &[&facility, release, &types]).await.map_err(|_| ())?;
    let mut total = 0;
    // Count only anchors still eligible in the serving database and selected release.
    for page in counts.chunks(200) {
        let anchors: Vec<_> = page.iter().map(|row| (facility, row.get::<_, Uuid>(0))).collect();
        let visible = references::batch(api, &anchors, release.as_deref()).await?;
        for (anchor, row) in anchors.iter().zip(page) {
            if visible.get(anchor).is_some_and(|reference| {
                countries.is_empty() || reference.country.as_deref().is_some_and(|code| countries.contains(&code))
            }) {
                total += row.get::<_, i64>(1);
            }
        }
    }
    Ok(total)
}

async fn list(
    State(api): State<ApiState>,
    Extension(cs): Extension<CommunityState>,
    query: Result<Query<BrowseQuery>, QueryRejection>,
) -> Response {
    if !cs.config.enabled || !cs.config.public_enabled {
        return disabled();
    }
    let Ok(Query(q)) = query else {
        return bad("browse parameters are invalid");
    };
    let limit = q.limit.unwrap_or(20);
    let countries: Vec<&str> = q.countries.as_deref().or(q.country.as_deref()).map(|s| s.split(',').collect()).unwrap_or_default();
    let types: Vec<&str> = q.types.as_deref().map(|s| s.split(',').collect()).unwrap_or_default();
    let sort = q.sort.as_deref().unwrap_or("newest");
    if !(1..=50).contains(&limit)
        || (q.countries.is_some() && q.country.is_some())
        || countries.len() > 249 || countries.iter().any(|s| !ISO_3166_ALPHA2.split_whitespace().any(|code| code == *s))
        || types.len() > 3 || types.iter().any(|s| !["facility", "evidence", "general"].contains(s))
        || !["newest", "oldest"].contains(&sort)
        || q.release_id.as_ref().is_some_and(|s| {
            s.is_empty()
                || s.len() > 160
                || !s
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
        })
    {
        return bad("browse parameters are invalid");
    }
    let cursor = match q.before.as_deref() {
        None => None,
        Some(s) => {
            let parsed = s.split_once('|').and_then(|(time, id)| {
                Some((
                    chrono::DateTime::parse_from_rfc3339(time)
                        .ok()?
                        .with_timezone(&Utc),
                    Uuid::parse_str(id).ok()?,
                ))
            });
            if parsed.is_none() {
                return bad("browse cursor is invalid");
            }
            parsed
        }
    };
    let mut timestamp = cursor.map(|c| c.0);
    let mut cursor_id = cursor.map(|c| c.1);
    let Ok(client) = pool(&api).await else {
        return unavailable();
    };
    let (comparison, direction) = if sort == "oldest" { (">", "ASC") } else { ("<", "DESC") };
    let sql = format!(
        "SELECT {PUBLIC_FIELDS} {PUBLIC_FROM} AND c.parent_contribution_id IS NULL AND ($1::uuid IS NULL OR c.target_facility_id=$1) AND ($3::timestamptz IS NULL OR (c.published_at,c.contribution_id){comparison}($3,$4::uuid)) AND (cardinality($5::text[])=0 OR c.post_kind=ANY($5)) ORDER BY c.published_at {direction},c.contribution_id {direction} LIMIT $6"
    );
    // Source data can live in another logical database. Scan bounded private
    // pages, resolve only their anchors through the public serving pool, then
    // apply country filters using that authoritative public metadata.
    let mut items=Vec::new();let mut exhausted=false;let mut scanned_cursor=None;
    for _ in 0..20 {
        let rows=match client.query(&sql,&[&q.facility_id,&q.release_id,&timestamp,&cursor_id,&types,&200i64]).await {
            Ok(rows)=>rows,Err(_)=>return unavailable(),
        };
        if rows.is_empty(){exhausted=true;break}
        let visible=match public_rows(&api,&rows,q.release_id.as_deref()).await {Ok(value)=>value,Err(())=>return unavailable()};
        for item in visible {
            if countries.is_empty() || item["country_code"].as_str().is_some_and(|code|countries.contains(&code)) {items.push(item)}
            if items.len()>limit as usize {break}
        }
        if items.len()>limit as usize {break}
        let last=rows.last().unwrap();timestamp=Some(last.get::<_,chrono::DateTime<Utc>>(2));cursor_id=Some(last.get::<_,Uuid>(0));
        scanned_cursor=Some(format!("{}|{}",timestamp.unwrap().to_rfc3339(),cursor_id.unwrap()));
        if rows.len()<200 {exhausted=true;break}
    }
    let next=if items.len()>limit as usize {
        items.truncate(limit as usize);
        items.last().map(|item|format!("{}|{}",item["published_at"].as_str().unwrap(),item["contribution_id"].as_str().unwrap()))
    }else if !exhausted {scanned_cursor}else{None};
    let mut response = json!({"contributions":items,"next_cursor":next});
    if let Some(facility) = q.facility_id.filter(|_| q.before.is_none()) {
        let shown = items.len() as i64;
        let total = if next.is_none() {
            shown
        } else {
            match facility_contribution_total(&api, &client, facility, &q.release_id, &types, &countries).await {
                Ok(total) => total,
                Err(()) => return unavailable(),
            }
        };
        // A concurrent withdrawal can make the second read smaller than the page.
        if total >= shown {
            response["total_count"] = json!(total);
        }
    }
    Json(response).into_response()
}

async fn detail(
    State(api): State<ApiState>,
    Extension(cs): Extension<CommunityState>,
    path: Result<Path<Uuid>, PathRejection>,
) -> Response {
    if !cs.config.enabled || !cs.config.public_enabled {
        return disabled();
    }
    let Ok(Path(id)) = path else {
        return bad("contribution ID is invalid");
    };
    let Ok(client) = pool(&api).await else {
        return unavailable();
    };
    let release: Option<String> = None;
    let sql = format!("SELECT {PUBLIC_FIELDS} {PUBLIC_FROM} AND c.contribution_id=$1");
    let rows=match client.query(&sql,&[&id,&release]).await {Ok(rows)=>rows,Err(_)=>return unavailable()};
    match public_rows(&api,&rows,None).await {
        Ok(mut rows) if !rows.is_empty()=>Json(rows.remove(0)).into_response(),
        Ok(_) => v2_error(
            StatusCode::NOT_FOUND,
            "contribution_unavailable",
            "This contribution is unavailable.",
        ),
        Err(()) => unavailable(),
    }
}

#[derive(Default, Deserialize)]
#[serde(deny_unknown_fields)]
struct ReplyQuery {
    limit: Option<i64>,
    after: Option<String>,
}

async fn replies(
    State(api): State<ApiState>,
    Extension(cs): Extension<CommunityState>,
    path: Result<Path<Uuid>, PathRejection>,
    query: Result<Query<ReplyQuery>, QueryRejection>,
) -> Response {
    if !cs.config.enabled || !cs.config.public_enabled { return disabled(); }
    let (Ok(Path(id)), Ok(Query(q))) = (path, query) else { return bad("reply browse parameters are invalid"); };
    let limit = q.limit.unwrap_or(20);
    if !(1..=50).contains(&limit) { return bad("reply limit is invalid"); }
    let cursor = match q.after.as_deref() {
        None => None,
        Some(value) => {
            let parsed = value.split_once('|').and_then(|(time, id)| Some((
                chrono::DateTime::parse_from_rfc3339(time).ok()?.with_timezone(&Utc), Uuid::parse_str(id).ok()?
            )));
            if parsed.is_none() { return bad("reply cursor is invalid"); }
            parsed
        }
    };
    let Ok(client) = pool(&api).await else { return unavailable(); };
    match client.query_opt(ELIGIBLE_ROOT, &[&id]).await {
        Ok(Some(parent)) => match references::available(&api,parent.get(1),parent.get(2)).await {
            Ok(true)=>{},Ok(false)=>return receipt_not_found(),Err(())=>return unavailable(),
        },
        Ok(None) => return receipt_not_found(),
        Err(_) => return unavailable(),
    }
    let release: Option<String> = None;
    let timestamp = cursor.map(|c| c.0);
    let cursor_id = cursor.map(|c| c.1);
    let sql = format!("SELECT {PUBLIC_FIELDS} {PUBLIC_FROM} AND c.parent_contribution_id=$1 AND ($3::timestamptz IS NULL OR (c.published_at,c.contribution_id)>($3,$4::uuid)) ORDER BY c.published_at,c.contribution_id LIMIT $5");
    let Ok(rows) = client.query(&sql, &[&id,&release,&timestamp,&cursor_id,&(limit+1)]).await else { return unavailable(); };
    let more = rows.len() > limit as usize;
    let next = if more { rows.get(limit as usize-1).map(|row| format!("{}|{}",row.get::<_,chrono::DateTime<Utc>>(2).to_rfc3339(),row.get::<_,Uuid>(0))) } else { None };
    let items=match public_rows(&api,&rows[..rows.len().min(limit as usize)],None).await {Ok(items)=>items,Err(())=>return unavailable()};
    Json(json!({"contributions":items,"next_cursor":next})).into_response()
}

#[cfg(test)]
mod tests {
    use super::*;
    fn sample() -> PublicationInput {
        PublicationInput {
            request_id: Some(Uuid::new_v4()),
            expected_review_token: Some("a".repeat(64)),
            privacy_checked: true,
            public_posting_approved: true,
            title: "Synthetic report".into(),
            body: "Synthetic context".into(),
            source_urls: vec!["https://example.test/source".into()],
            observed_on: None,
            review_outcome: "corroborated".into(),
            review_summary: "Checked the document and facility association.".into(),
            target_release_id: None,
            facility_name: None,
            country_code: None,
            locality: None,
            public_username: None,
        }
    }
    #[test]
    fn requires_scoped_review_and_safe_sources() {
        assert!(validate_publication(&sample()).is_ok());
        let mut value = sample();
        value.review_summary.clear();
        assert!(validate_publication(&value).is_err());
        let mut value = sample();
        value.source_urls = vec!["javascript:alert(1)".into()];
        assert!(validate_publication(&value).is_err());
        let mut value = sample();
        value.source_urls = vec!["https://user:password@example.test/".into()];
        assert!(validate_publication(&value).is_err());
        let mut value = sample();
        value.review_outcome = "verified".into();
        assert!(validate_publication(&value).is_err());
        let mut value = sample();
        value.observed_on = Some("2026-02-30".into());
        assert!(validate_publication(&value).is_err());
    }
}

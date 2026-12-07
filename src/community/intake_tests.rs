//! Synthetic SQL/HTTP proof in the canonical owned standard database.
//! The separate v0 acceptance remains required for real source/role boundaries.
use super::*;
use axum::{body::{Body,to_bytes},http::Request};
use tower::ServiceExt;

async fn call(app:&Router,path:&str,body:Option<Value>,token:Option<&str>)->(StatusCode,Value) {
    let mut request=Request::builder().uri(path).method(if body.is_some(){"POST"}else{"GET"});
    if let Some(token)=token {request=request.header("authorization",format!("Bearer {token}"));}
    let response=app.clone().oneshot(request.header("content-type","application/json")
        .body(body.map_or_else(Body::empty,|body|Body::from(body.to_string()))).unwrap()).await.unwrap();
    (response.status(),serde_json::from_slice(&to_bytes(response.into_body(),128*1024).await.unwrap()).unwrap())
}

async fn publish(app:&Router,id:&str,kind:&str,token:&str)->Value {
    let (status,context)=call(app,&format!("/api/private/community/submissions/{id}/publication"),None,Some(token)).await;
    assert_eq!(status,StatusCode::OK);
    let (status,published)=call(app,&format!("/api/private/community/submissions/{id}/publish"),Some(json!({
        "request_id":Uuid::new_v4(),"expected_review_token":context["review_token"],
        "privacy_checked":true,"public_posting_approved":true,"title":"Synthetic forum post",
        "body":"Synthetic public content.","source_urls":[],
        "review_outcome":if kind=="general" {"not_applicable"} else {"inconclusive"},
        "review_summary":"Synthetic content and privacy review.","public_username":"Project team"
    })),Some(token)).await;
    assert_eq!(status,StatusCode::OK);
    published
}

#[tokio::test]
#[ignore="requires the explicitly owned, empty standard PostGIS database"]
async fn postgres_intake_and_moderator_authorship() {
    assert_eq!(std::env::var("UEC_STANDARD_COMMUNITY_ACCEPTANCE").as_deref(),Ok("1"));
    let dsn=std::env::var("UEC_DATABASE_URL").unwrap();
    let url=reqwest::Url::parse(&dsn).unwrap();
    assert_eq!(url.host_str(),Some("127.0.0.1"));assert_eq!(url.path(),"/uec");
    assert_eq!(url.port().map(|port|port.to_string()),std::env::var("UEC_PIPELINE_DB_PORT").ok());
    let mut config=deadpool_postgres::Config::new();config.url=Some(dsn);
    let pool=config.create_pool(Some(deadpool_postgres::Runtime::Tokio1),tokio_postgres::NoTls).unwrap();
    let client=pool.get().await.unwrap();
    let empty=client.query_one("SELECT current_database(),(SELECT count(*) FROM uec.source_records),(SELECT count(*) FROM uec.release_members)",&[]).await.unwrap();
    assert_eq!(empty.get::<_,&str>(0),"uec");assert_eq!((empty.get::<_,i64>(1),empty.get::<_,i64>(2)),(0,0),"only an empty standard fixture database is allowed");
    drop(client);
    let token="synthetic-standard-moderator-token".repeat(2);
    let maintenance="synthetic-standard-maintenance-token".repeat(2);
    let mut config=CommunityConfig::local_pilot(true,180,180,180,200,2000,token.clone()).unwrap();
    config.operator_tokens.push(maintenance.clone());
    config.operators=vec![
        ConfiguredOperator{id:"human".into(),label:"Project moderator".into(),token:token.clone(),public_name:Some("Project team".into())},
        ConfiguredOperator{id:"maintenance".into(),label:"Maintenance".into(),token:maintenance.clone(),public_name:None},
    ];
    let app=routes(config).with_state(ApiState{database:Some(pool.clone()),community_database:Some(pool),dev_preview_token:None,dev_test_release_id:None,dev_test_release_token:None});
    let submission=json!({"kind":"general","title":"Synthetic forum post","description":"Synthetic public content.","public_username":"Project team","publication_consent":true,"consent":true});
    let (status,_)=call(&app,"/api/community/submissions",Some({let mut body=submission.clone();body["author_role"]=json!("moderator");body}),None).await;
    assert_eq!(status,StatusCode::BAD_REQUEST);
    let (status,visitor)=call(&app,"/api/community/submissions",Some(submission.clone()),None).await;
    assert_eq!(status,StatusCode::CREATED);
    let visitor_id=visitor["submission_id"].as_str().unwrap();
    let visitor_post=publish(&app,visitor_id,"general",&token).await;
    let (status,public)=call(&app,&format!("/api/community/contributions/{}",visitor_post["contribution_id"].as_str().unwrap()),None,None).await;
    assert_eq!(status,StatusCode::OK);assert_eq!(public["author_role"],"community");
    let request=json!({"request_id":Uuid::new_v4(),"submission":submission});
    let (status,_)=call(&app,"/api/private/community/posts",Some(request.clone()),Some(&maintenance)).await;
    assert_eq!(status,StatusCode::NOT_FOUND);
    let (status,staff)=call(&app,"/api/private/community/posts",Some(request.clone()),Some(&token)).await;
    assert_eq!(status,StatusCode::CREATED);assert!(staff.get("receipt_secret").is_none());
    let staff_id=staff["submission_id"].as_str().unwrap();
    let (status,retry)=call(&app,"/api/private/community/posts",Some(request),Some(&token)).await;
    assert_eq!(status,StatusCode::OK);assert_eq!(retry["submission_id"],staff["submission_id"]);
    let (status,_)=call(&app,&format!("/api/private/community/submissions/{staff_id}/publish"),Some(json!({
        "request_id":Uuid::new_v4(),"expected_review_token":staff["review_token"],"privacy_checked":true,"public_posting_approved":true,
        "title":"Synthetic forum post","body":"Synthetic public content.","source_urls":[],"review_outcome":"not_applicable","review_summary":"Synthetic review."
    })),Some(&maintenance)).await;
    assert_eq!(status,StatusCode::NOT_FOUND);
    let topic=publish(&app,staff_id,"general",&token).await;
    let (status,public)=call(&app,&format!("/api/community/contributions/{}",topic["contribution_id"].as_str().unwrap()),None,None).await;
    assert_eq!(status,StatusCode::OK);assert_eq!(public["author_role"],"moderator");
    let (status,reply)=call(&app,"/api/private/community/posts",Some(json!({"request_id":Uuid::new_v4(),"submission":{
        "kind":"reply","parent_contribution_id":topic["contribution_id"],"description":"Synthetic staff reply.","consent":true,"publication_consent":true
    }})),Some(&token)).await;
    assert_eq!(status,StatusCode::CREATED);
    let reply_id=reply["submission_id"].as_str().unwrap();let reply_post=publish(&app,reply_id,"reply",&token).await;
    let (status,replies)=call(&app,&format!("/api/community/contributions/{}/replies",topic["contribution_id"].as_str().unwrap()),None,None).await;
    assert_eq!(status,StatusCode::OK);assert_eq!(replies["contributions"][0]["author_role"],"moderator");
    for id in [visitor_id,staff_id] {
        let (status,_)=call(&app,&format!("/api/private/community/submissions/{id}/disposition"),Some(json!({"action":"remove","reason_code":"privacy"})),Some(&token)).await;
        assert_eq!(status,StatusCode::OK);
    }
    let (status,_)=call(&app,&format!("/api/community/contributions/{}",reply_post["contribution_id"].as_str().unwrap()),None,None).await;
    assert_eq!(status,StatusCode::NOT_FOUND);
}

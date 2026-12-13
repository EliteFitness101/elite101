import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const cors={"Access-Control-Allow-Origin":"https://elite.resofit.fit","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json"};
const json=(b:unknown,s=200)=>new Response(JSON.stringify(b),{status:s,headers:cors});
const text=(v:unknown,m:number)=>typeof v==="string"?v.trim().slice(0,m):"";
async function sha(v:string){const d=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(v));return Array.from(new Uint8Array(d)).map(b=>b.toString(16).padStart(2,"0")).join("")}

async function handleGrowthMode(b:Record<string,unknown>,req:Request):Promise<Response>{
 const mode=text(b.mode,40),audience=text(b.audience,20);
 const ip=(req.headers.get("cf-connecting-ip")||req.headers.get("x-forwarded-for")||"unknown").split(",")[0].trim();
 const ipHash=await sha(ip),ua=text(req.headers.get("user-agent"),500);
 const campaignId=text(b.campaign_id,50)||null;
 const source=text(b.source,120)||"elite.resofit.fit";
 const utm_source=text(b.utm_source,120)||null,utm_medium=text(b.utm_medium,120)||null;
 const utm_campaign=text(b.utm_campaign,160)||null,utm_content=text(b.utm_content,160)||null;
 const referral_code=text(b.referral_code,80)||null;
 if(mode==="event"){
  const eventType=text(b.event_type,40);
  if(!["landing_view","cta_click","form_started","form_submitted"].includes(eventType)||!["host","supporter"].includes(audience))return json({ok:false,message:"Invalid campaign event."},400);
  if(ip!=="unknown"){
   const {count}=await db.from("elite_growth_events").select("id",{count:"exact",head:true}).eq("ip_hash",ipHash).gte("created_at",new Date(Date.now()-3600000).toISOString());
   if((count??0)>=120)return json({ok:false,message:"Event limit reached."},429);
  }
  if(campaignId){
   const {data:campaign,error}=await db.from("elite_growth_campaigns").select("id,status,audience,starts_at,ends_at").eq("id",campaignId).maybeSingle();
   if(error||!campaign||campaign.status!=="active"||campaign.audience!==audience||(campaign.starts_at&&new Date(campaign.starts_at)>new Date())||(campaign.ends_at&&new Date(campaign.ends_at)<=new Date()))return json({ok:false,message:"Campaign is not active."},404);
  }
  const {error}=await db.from("elite_growth_events").insert({
   campaign_id:campaignId,event_type:eventType,audience,session_id:text(b.session_id,100)||null,source,
   utm_source,utm_medium,utm_campaign,utm_content,referral_code,ip_hash:ipHash
  });
  if(error)throw error;
  return json({ok:true});
 }
 if(mode!=="supporter_lead")return json({ok:false,message:"Unsupported growth request."},400);
 if(audience && audience!=="supporter")return json({ok:false,message:"Invalid supporter audience."},400);
 const fullName=text(b.full_name,100),email=text(b.email,255).toLowerCase(),phone=text(b.phone,25);
 const country=text(b.country,80)||"Nigeria",interest=text(b.interest,500),preferredContact=text(b.preferred_contact,20);
 if(fullName.length<2||(!email&&!phone)||(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))||(phone&&phone.length<7)||interest.length<3||
  !["email","phone","whatsapp"].includes(preferredContact)||(preferredContact==="email"&&!email)||(["phone","whatsapp"].includes(preferredContact)&&!phone)||
  b.privacy_consent!==true||b.age_confirmed!==true)return json({ok:false,message:"Complete the required contact, age and privacy-consent fields."},400);
 if(ip!=="unknown"){
  const {count}=await db.from("elite_supporter_leads").select("id",{count:"exact",head:true}).eq("ip_hash",ipHash).gte("created_at",new Date(Date.now()-3600000).toISOString());
  if((count??0)>=8)return json({ok:false,message:"Please wait before submitting another enquiry."},429);
 }
 if(campaignId){
  const {data:campaign,error}=await db.from("elite_growth_campaigns").select("id,status,audience,starts_at,ends_at").eq("id",campaignId).maybeSingle();
  if(error||!campaign||campaign.status!=="active"||campaign.audience!=="supporter"||(campaign.starts_at&&new Date(campaign.starts_at)>new Date())||(campaign.ends_at&&new Date(campaign.ends_at)<=new Date()))return json({ok:false,message:"This campaign is no longer active."},404);
 }
 if(email){
  const {data:existing}=await db.from("elite_supporter_leads").select("id").eq("email",email).neq("status","opted_out").limit(1).maybeSingle();
  if(existing)return json({ok:false,message:"An active supporter enquiry already exists for this email."},409);
 }
 if(phone){
  const {data:existing}=await db.from("elite_supporter_leads").select("id").eq("phone",phone).neq("status","opted_out").limit(1).maybeSingle();
  if(existing)return json({ok:false,message:"An active supporter enquiry already exists for this phone number."},409);
 }
 const reference="ELITES-"+crypto.randomUUID().replaceAll("-","").slice(0,10).toUpperCase();
 const marketingConsent=b.marketing_consent===true,now=new Date().toISOString();
 const {data:lead,error}=await db.from("elite_supporter_leads").insert({
  reference_code:reference,full_name:fullName,email:email||null,phone:phone||null,country,interest,preferred_contact:preferredContact,
  campaign_id:campaignId,source,utm_source,utm_medium,utm_campaign,utm_content,utm_term:text(b.utm_term,160)||null,referral_code,
  privacy_consent:true,privacy_consent_at:now,marketing_consent:marketingConsent,marketing_consent_at:marketingConsent?now:null,
  age_confirmed:true,ip_hash:ipHash,user_agent:ua
 }).select("id,reference_code").single();
 if(error)throw error;
 const {error:eventError}=await db.from("elite_growth_events").insert({
  campaign_id:campaignId,event_type:"form_submitted",audience:"supporter",session_id:text(b.session_id,100)||null,
  source,utm_source,utm_medium,utm_campaign,utm_content,referral_code,ip_hash:ipHash
 });
 if(eventError)console.error("Supporter lead saved; event attribution log failed",eventError);
 return json({ok:true,reference:lead.reference_code});
}

Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({ok:false,message:"POST required"},405);
 let applicationId:string|null=null; let chatb2kAccepted=false;
 try{
  const b=await req.json(); if(text(b.website,40))return json({ok:true,message:"Application received."});
  if(text(b.mode,40)==="event"||text(b.mode,40)==="supporter_lead")return await handleGrowthMode(b,req);
  const full_name=text(b.full_name,100),email=text(b.email,255).toLowerCase(),phone=text(b.phone,25),age=Number(b.age);
  const country=text(b.country,80)||"Nigeria",state=text(b.state,80)||null,city=text(b.city,80);
  const bigo_username=text(b.bigo_username,80)||null,bigo_uid=text(b.bigo_uid,80)||null,tiktok=text(b.tiktok,80)||null,instagram=text(b.instagram,80)||null;
  const experience=text(b.experience,2000)||null,availability=text(b.availability,500)||null,languages=text(b.languages,300)||null,device=text(b.device,200)||null;
  const content_category=text(b.content_category,200)||null,source_channel=text(b.source_channel,100)||"elite.resofit.fit";
  const utm_source=text(b.utm_source,120)||null,utm_medium=text(b.utm_medium,120)||null,utm_campaign=text(b.utm_campaign,160)||null,utm_content=text(b.utm_content,160)||null,referral_code=text(b.referral_code,80)||null,campaign_id=text(b.campaign_id,50)||null;
  const internet_ready=b.internet_ready===true,whatsapp_opt_in=b.whatsapp_opt_in===true;
  const countryTier=["Nigeria","Ghana","Kenya","South Africa","Tanzania","Uganda"].includes(country)?"A":["Rwanda","Zambia","Zimbabwe","Cameroon","Sierra Leone","Liberia"].includes(country)?"B":"C";
  if(full_name.length<2||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||phone.length<7||!Number.isInteger(age)||age<18||age>80||city.length<2||b.consent_age!==true||b.consent_identity!==true||b.consent_terms!==true)return json({ok:false,message:"Please complete all required eligibility and consent fields."},400);
  const ip=(req.headers.get("cf-connecting-ip")||req.headers.get("x-forwarded-for")||"unknown").split(",")[0].trim(),ipHash=await sha(ip),ua=text(req.headers.get("user-agent"),500),since=new Date(Date.now()-3600000).toISOString();
  const {count}=await db.from("elite_host_applications").select("id",{count:"exact",head:true}).eq("ip_hash",ipHash).gte("created_at",since);
  if((count??0)>=5)return json({ok:false,message:"Too many applications from this connection. Please try again later."},429);
  const {data:existing}=await db.from("elite_host_applications").select("id,status").eq("email",email).in("status",["pending","reviewing","audition","verified","accepted"]).limit(1).maybeSingle();
  if(existing)return json({ok:false,message:"An active application already exists for this email."},409);
  const reference_number="ELITE-"+crypto.randomUUID().replaceAll("-","").slice(0,12).toUpperCase();
  const {data:app,error:ae}=await db.from("applications").insert({full_name,email,phone,age,location:[city,state,country].filter(Boolean).join(", "),prior_experience:experience,notes:JSON.stringify({bigo_username,bigo_uid,tiktok,instagram,availability,languages,device,content_category,internet_ready,whatsapp_opt_in}),stage:"new",program:"Elite NG Live Host",cohort:"BIGO Live",reference_number,source:"elite.resofit.fit",campaign:"elite_live_host_recruitment",attribution:{pathway:"live_host",first_platform:"BIGO Live",source_channel,utm_source,utm_medium,utm_campaign,utm_content,referral_code,campaign_id},tags:["elite","live_host","bigo","recruitment"],status:"pending"}).select("id").single(); if(ae)throw ae; applicationId=app.id;
  const {data:v,error:ve}=await db.from("candidate_verifications").insert({application_id:app.id,verification_type:"phone",provider:"elite_review",status:"pending",metadata:{pathway:"elite_live_host",platform:"BIGO Live",next_step:"phone_otp"}}).select("id").single(); if(ve)throw ve;
  const {error:ce}=await db.from("verification_consents").insert({application_id:app.id,purpose:"identity",consent_text_version:"elite-live-host-v1",consent_method:"web",ip_hash:ipHash,user_agent_hash:await sha(ua)}); if(ce)throw ce;
  const {data:ea,error:ee}=await db.from("elite_host_applications").insert({application_id:app.id,full_name,email,phone,age,country,state,city,bigo_username,bigo_uid,tiktok,instagram,experience,availability,languages,device,content_category,internet_ready,whatsapp_opt_in,source_channel,utm_source,utm_medium,utm_campaign,utm_content,referral_code,country_tier:countryTier,consent_age:true,consent_identity:true,consent_terms:true,status:"pending",verification_status:"pending",source:"elite.resofit.fit",campaign:"elite_live_host_recruitment",ip_hash:ipHash,user_agent:ua,metadata:{pathway:"live_host",first_platform:"BIGO Live",application_reference:reference_number,verification_id:v.id,consent_version:"elite-live-host-v1",next_step:"phone_otp",utm_source,utm_medium,utm_campaign,utm_content,referral_code,campaign_id}}).select("id").single(); if(ee)throw ee;
  // ChatB2K dynamic talent intelligence is additive: application acceptance remains successful if enrichment or messaging is temporarily unavailable.
  try {
   const engineUrl=Deno.env.get("SUPABASE_URL")+"/functions/v1/chatb2k-talent-intelligence";
   const engineKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
   const engineResponse=await fetch(engineUrl,{method:"POST",headers:{"Content-Type":"application/json","apikey":engineKey,"Authorization":"Bearer "+engineKey},body:JSON.stringify({profile_type:"host",source_id:ea.id,profile:{display_name:full_name,email,phone,whatsapp_opt_in,telegram_opt_in:b.telegram_opt_in===true,telegram_chat_id:text(b.telegram_chat_id,80),timezone:text(b.timezone,100),preferred_language:text(b.preferred_language,40),preferred_channels:["whatsapp","telegram"],career_choices:[content_category||"BIGO Live hosting"],goals:[text(b.personal_goal,500),text(b.dream_goal,500)].filter(Boolean),bio:experience,social_review_consent:b.social_review_consent===true,social_profiles:[{platform:"BIGO Live",handle:bigo_username||"",url:text(b.bigo_profile_url,1000)},{platform:"TikTok",handle:tiktok||"",url:text(b.tiktok_url,1000)},{platform:"Instagram",handle:instagram||"",url:text(b.instagram_url,1000)}].filter(x=>x.handle||x.url)}})});
   if(!engineResponse.ok){console.error("ChatB2K talent enrichment queued/failed",engineResponse.status,await engineResponse.text().catch(()=> ""));}else{chatb2kAccepted=true;}
  }catch(engineError){console.error("ChatB2K talent enrichment unavailable; application preserved",engineError);}
  return json({ok:true,application_id:ea.id,reference:reference_number,message:"Application received.",chatb2k_status:chatb2kAccepted?"accepted_for_processing":"retry_required"});
 }catch(e){if(applicationId){await db.from("verification_consents").delete().eq("application_id",applicationId);await db.from("candidate_verifications").delete().eq("application_id",applicationId);await db.from("elite_host_applications").delete().eq("application_id",applicationId);await db.from("applications").delete().eq("id",applicationId);} console.error("elite-host-apply error",e);return json({ok:false,message:"Application could not be submitted."},500);}
});
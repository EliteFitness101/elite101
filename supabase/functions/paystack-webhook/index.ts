import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
async function hmacSha512(body:string,secret:string){const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-512"},false,["sign"]);const sig=await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(body));return Array.from(new Uint8Array(sig)).map(b=>b.toString(16).padStart(2,"0")).join("");}
async function runtimeSecret(admin:any,name:string):Promise<string>{const {data,error}=await admin.rpc("chatb2k_get_runtime_secret",{p_name:name});if(error||typeof data!=="string"||!data.trim())throw new Error("runtime_secret_unavailable:"+name);return data.trim();}
async function encryptAuthorizationBundle(admin:any,bundle:Record<string,string>){const hex=await runtimeSecret(admin,"PAYSTACK_AUTH_ENCRYPTION_KEY");if(!/^[0-9a-f]{64}$/i.test(hex))throw new Error("authorization_encryption_key_invalid");const raw=new Uint8Array(hex.match(/.{2}/g)!.map((v)=>parseInt(v,16)));const key=await crypto.subtle.importKey("raw",raw,{name:"AES-GCM"},false,["encrypt"]);const iv=crypto.getRandomValues(new Uint8Array(12));const encrypted=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,new TextEncoder().encode(JSON.stringify(bundle)));const b64=(v:Uint8Array)=>btoa(String.fromCharCode(...v));return{ciphertext:b64(new Uint8Array(encrypted)),iv:b64(iv)};}
async function decryptAuthorizationBundle(admin:any,ciphertext:string,ivB64:string){const hex=await runtimeSecret(admin,"PAYSTACK_AUTH_ENCRYPTION_KEY");if(!/^[0-9a-f]{64}$/i.test(hex))throw new Error("authorization_encryption_key_invalid");const raw=new Uint8Array(hex.match(/.{2}/g)!.map((v)=>parseInt(v,16)));const key=await crypto.subtle.importKey("raw",raw,{name:"AES-GCM"},false,["decrypt"]);const iv=Uint8Array.from(atob(ivB64),(c)=>c.charCodeAt(0));const bytes=Uint8Array.from(atob(ciphertext),(c)=>c.charCodeAt(0));const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv},key,bytes);return JSON.parse(new TextDecoder().decode(plain)) as {authorization_code:string;subscription_email_token:string};}
async function sha256(value:string){const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));return Array.from(new Uint8Array(digest)).map(b=>b.toString(16).padStart(2,"0")).join("");}
function constantTimeEqual(a:string,b:string){if(a.length!==b.length)return false;let mismatch=0;for(let i=0;i<a.length;i++)mismatch|=a.charCodeAt(i)^b.charCodeAt(i);return mismatch===0;}
async function sendTikTokPurchase(args:{reference:string;email:string;ttclid?:string|null;amount:number;currency:string;sku:string;productName:string},pixelId:string){
  const token=Deno.env.get("TIKTOK_EVENTS_API_ACCESS_TOKEN")??Deno.env.get("TIKTOK_EVENTS_API_TOKEN")??"";
  const eventId=`paystack:${args.reference}`;
  const user:Record<string,unknown>={email:await sha256(args.email.trim().toLowerCase())};
  if(args.ttclid)user.ttclid=args.ttclid;
  const payload={event_source:"web",event_source_id:pixelId,data:[{event:"Purchase",event_time:Math.floor(Date.now()/1000),event_id:eventId,user,page:{url:"https://www.resofit.fit/shop"},properties:{currency:args.currency,value:args.amount,content_type:"product",content_ids:[args.sku],contents:[{content_id:args.sku,content_name:args.productName,quantity:1,price:args.amount}]}}]};
  if(!token){console.error("TikTok Events API: missing TIKTOK_EVENTS_API_ACCESS_TOKEN");return{sent:false,reason:"missing_token",payload};}
  if(!pixelId){console.error("TikTok Events API: missing canonical TIKTOK_PIXEL_ID");return{sent:false,reason:"missing_pixel_id",payload};}
  try{
    const response=await fetch("https://business-api.tiktok.com/open_api/v1.3/event/track/",{method:"POST",headers:{"Content-Type":"application/json","Access-Token":token},body:JSON.stringify(payload)});
    const responseBody=await response.text();let parsed:any=null;try{parsed=JSON.parse(responseBody)}catch{}
    if(!response.ok||!parsed||parsed.code!==0){console.error("TikTok Events API rejected Purchase",{httpStatus:response.status,code:parsed?.code??null,message:parsed?.message??null,reference:args.reference});return{sent:false,reason:"tiktok_rejected",httpStatus:response.status,code:parsed?.code??null,payload};}
    console.info("TikTok Events API accepted Purchase",{httpStatus:response.status,code:parsed.code,requestId:parsed.request_id??null,eventId,reference:args.reference});return{sent:true,eventId};
  }catch(error){console.error("TikTok Events API request failed",{reference:args.reference,error:String(error)});return{sent:false,reason:"request_failed",payload};}
}
Deno.serve(async(req)=>{if(req.method==="OPTIONS")return new Response(null,{status:204});if(req.method!=="POST")return json({error:"Method not allowed"},405);const bodyText=await req.text();try{const signature=req.headers.get("x-paystack-signature")??"";const secret=Deno.env.get("PAYSTACK_SECRET_KEY")??"";if(!secret||!secret.startsWith("sk_live_"))return json({error:"Production Paystack live secret is required"},500);const expected=await hmacSha512(bodyText,secret);if(!constantTimeEqual(signature,expected))return json({error:"Invalid signature"},401);const event=JSON.parse(bodyText);
const eliteAdmin=createClient(Deno.env.get("SUPABASE_URL")??"",Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??"",{auth:{persistSession:false}});
const eliteData=event?.data??{};
const eliteSubscriptionCode=String(eliteData?.subscription_code??eliteData?.subscription?.subscription_code??"").trim();
const elitePlanCode=String(eliteData?.plan?.plan_code||(typeof eliteData?.plan==="string"?eliteData.plan:"")||eliteData?.plan_code||eliteData?.subscription?.plan?.plan_code||"").trim();
const eliteEmail=String(eliteData?.customer?.email??eliteData?.email??eliteData?.subscription?.customer?.email??"").trim().toLowerCase();
const syncEliteRequest=async(userId:string|null,offerSlug:string,status:string,reference:string)=>{
 if(!userId||!offerSlug)return;
 const now=new Date().toISOString();
 const entitlementStatus=status==="non_renewing"?"active":status;
 const patch:Record<string,unknown>={subscription_status:entitlementStatus,subscription_plan:offerSlug,billing_reference:reference,updated_at:now};
 if(entitlementStatus==="active")patch.status="in_progress";
 const {error}=await eliteAdmin.from("elite_media_requests").update(patch).eq("user_id",userId).eq("intent",`elite-${offerSlug}`).in("status",["pending","approved","in_progress"]);
 if(error)throw error;
};
if((event.event==="charge.failed"&&eliteData?.metadata?.checkout_channel==="elite_agency_tokenization")||["refund.processed","refund.pending","refund.processing","refund.failed","refund.needs-attention"].includes(event.event)){
 const transactionReference=String(eliteData?.reference??eliteData?.transaction?.reference??eliteData?.transaction_reference??"").trim();
 if(transactionReference){
  const {data:tokenRow,error:tokenLookupError}=await eliteAdmin.from("elite_agency_authorizations").select("id,status,metadata,paystack_subscription_code,checkout_reference").eq("tokenization_reference",transactionReference).maybeSingle();
  if(tokenLookupError)throw tokenLookupError;
  if(tokenRow){
   const now=new Date().toISOString();
   if(event.event==="charge.failed"){
    await eliteAdmin.from("elite_agency_authorizations").update({status:"failed",metadata:{...(tokenRow.metadata??{}),charge_failed:true},updated_at:now}).eq("id",tokenRow.id).eq("status","pending");
    return json({received:true,agency_tokenization:"charge_failed"});
   }
   const refundStatus=event.event==="refund.processed"?"processed":event.event==="refund.pending"?"pending":event.event==="refund.processing"?"processing":event.event==="refund.needs-attention"?"needs-attention":"failed";
   const patch:Record<string,unknown>={refund_status:refundStatus,updated_at:now};
   if(refundStatus==="failed"||refundStatus==="needs-attention"){
    patch.status="manual_review";
    if(tokenRow.paystack_subscription_code&&tokenRow.checkout_reference){
     const {data:secureRow,error:secureLookupError}=await eliteAdmin.from("elite_paystack_authorizations").select("authorization_ciphertext,authorization_iv").eq("checkout_reference",tokenRow.checkout_reference).maybeSingle();
     if(secureLookupError)throw secureLookupError;
     if(secureRow){
      const bundle=await decryptAuthorizationBundle(eliteAdmin,String(secureRow.authorization_ciphertext),String(secureRow.authorization_iv));
      const disableResponse=await fetch("https://api.paystack.co/subscription/disable",{method:"POST",headers:{Authorization:"Bearer "+secret,"Content-Type":"application/json"},body:JSON.stringify({code:String(tokenRow.paystack_subscription_code),token:String(bundle.subscription_email_token)}),signal:AbortSignal.timeout(15000)});
      const disablePayload=await disableResponse.json().catch(()=>null);
      patch.metadata={...(tokenRow.metadata??{}),refund_failed:true,subscription_disable_accepted:disableResponse.ok&&disablePayload?.status===true};
     }
    }
   }
   await eliteAdmin.from("elite_agency_authorizations").update(patch).eq("id",tokenRow.id);
   return json({received:true,agency_tokenization_refund:refundStatus});
  }
 }
}
if(event.event==="charge.success"&&eliteData?.metadata?.checkout_channel==="elite_agency_tokenization"){
 const tokenRef=String(eliteData?.reference??"").trim();
 const {data:tokenRow,error:tokenLookupError}=await eliteAdmin.from("elite_agency_authorizations").select("*").eq("tokenization_reference",tokenRef).maybeSingle();
 if(tokenLookupError)throw tokenLookupError;
 if(!tokenRow)return json({error:"Agency tokenization context not found"},404);
 if(tokenRow.status!=="pending")return json({received:true,agency_tokenization:"already_processed",status:tokenRow.status});
 const {data:claimed,error:claimError}=await eliteAdmin.from("elite_agency_authorizations").update({status:"processing",updated_at:new Date().toISOString()}).eq("id",tokenRow.id).eq("status","pending").select("id").maybeSingle();
 if(claimError)throw claimError;
 if(!claimed)return json({received:true,agency_tokenization:"duplicate"});
 try{
  const verificationResponse=await fetch("https://api.paystack.co/transaction/verify/"+encodeURIComponent(tokenRef),{headers:{Authorization:"Bearer "+secret},signal:AbortSignal.timeout(15000)});
  const verification=await verificationResponse.json().catch(()=>null);
  const verified=verification?.data;
  const verifiedMetadata=verified?.metadata??{};
  const valid=verificationResponse.ok&&verification?.status===true&&verified?.status==="success"&&
   Number(verified?.amount)===Number(tokenRow.tokenization_amount_kobo)&&verified?.currency==="NGN"&&
   String(verified?.customer?.email??"").trim().toLowerCase()===String(tokenRow.email).trim().toLowerCase()&&
   String(verifiedMetadata?.checkout_reference??"")===String(tokenRow.checkout_reference)&&
   String(verifiedMetadata?.auth_user_id??"")===String(tokenRow.user_id)&&
   String(verifiedMetadata?.paystack_plan_code??"")===String(tokenRow.paystack_plan_code);
  if(!valid)throw new Error("agency_tokenization_verification_mismatch");
  const authorization=verified?.authorization??{};
  const customer=verified?.customer??{};
  const refundResponse=await fetch("https://api.paystack.co/refund",{method:"POST",headers:{Authorization:"Bearer "+secret,"Content-Type":"application/json"},body:JSON.stringify({transaction:tokenRef,amount:Number(tokenRow.tokenization_amount_kobo)}),signal:AbortSignal.timeout(15000)});
  const refundPayload=await refundResponse.json().catch(()=>null);
  if(!refundResponse.ok||refundPayload?.status!==true)throw new Error("agency_tokenization_refund_rejected");
  const refundReference=String(refundPayload?.data?.refund_reference??refundPayload?.data?.reference??"");
  if(["failed","needs-attention"].includes(String(refundPayload?.data?.status??"").toLowerCase())){
   await eliteAdmin.from("elite_agency_authorizations").update({status:"manual_review",refund_status:"failed",refund_reference:refundReference||null,metadata:{...(tokenRow.metadata??{}),refund_failed:true},updated_at:new Date().toISOString()}).eq("id",tokenRow.id);
   return json({received:true,agency_tokenization:"refund_failed_manual_review"});
  }
  const secureBundle=await encryptAuthorizationBundle(eliteAdmin,{authorization_code:String(authorization?.authorization_code??""),subscription_email_token:""});
  const secureInsert=await eliteAdmin.from("elite_paystack_authorizations").upsert({
   checkout_reference:tokenRow.checkout_reference,customer_email:tokenRow.email,
   authorization_ciphertext:secureBundle.ciphertext,authorization_iv:secureBundle.iv,encryption_key_version:"v1",
   reusable:authorization?.reusable===true,card_type:authorization?.card_type??null,last4:authorization?.last4??null,
   exp_month:authorization?.exp_month??null,exp_year:authorization?.exp_year??null,bank:authorization?.bank??null,
   country_code:authorization?.country_code??null,signature_hash:authorization?.signature?await sha256(String(authorization.signature)):null,
   verification_transaction_reference:tokenRef,refund_reference:refundReference||null,
   refund_status:String(refundPayload?.data?.status??"pending"),subscription_status:"pending",
   recurring_consent_at:new Date().toISOString(),recurring_consent_version:"agency-tokenization-v1",
   verified_at:verified?.paid_at??new Date().toISOString(),user_id:tokenRow.user_id,offer_slug:tokenRow.offer_slug,
   paystack_plan_code:tokenRow.paystack_plan_code,paystack_customer_code:customer?.customer_code?String(customer.customer_code):null
  },{onConflict:"checkout_reference"});
  if(secureInsert.error)throw secureInsert.error;
  const {error:refundPersistError}=await eliteAdmin.from("elite_agency_authorizations").update({
   status:"refund_pending",refund_status:String(refundPayload?.data?.status??"pending"),refund_reference:refundReference||null,
   paystack_customer_code:customer?.customer_code?String(customer.customer_code):null,
   metadata:{...(tokenRow.metadata??{}),authorization_reusable:authorization?.reusable===true}
  ,updated_at:new Date().toISOString()}).eq("id",tokenRow.id);
  if(refundPersistError)throw refundPersistError;
  if(authorization?.reusable!==true||!authorization?.authorization_code||!customer?.customer_code){
   await eliteAdmin.from("elite_agency_authorizations").update({status:"authorization_failed_refunded",refund_status:String(refundPayload?.data?.status??"pending"),refund_reference:refundReference||null,metadata:{...(tokenRow.metadata??{}),authorization_reusable:false},updated_at:new Date().toISOString()}).eq("id",tokenRow.id);
   return json({received:true,agency_tokenization:"refunded_authorization_not_reusable"});
  }
  const startAt=new Date(new Date(verified?.paid_at??Date.now()).getTime()+7*24*60*60*1000);
  const subscriptionResponse=await fetch("https://api.paystack.co/subscription",{method:"POST",headers:{Authorization:"Bearer "+secret,"Content-Type":"application/json"},body:JSON.stringify({customer:String(customer.customer_code),plan:String(tokenRow.paystack_plan_code),authorization:String(authorization.authorization_code),start_date:startAt.toISOString()}),signal:AbortSignal.timeout(15000)});
  const subscriptionPayload=await subscriptionResponse.json().catch(()=>null);
  if(!subscriptionResponse.ok||subscriptionPayload?.status!==true||!subscriptionPayload?.data?.subscription_code||!subscriptionPayload?.data?.email_token)
   throw new Error("agency_subscription_schedule_rejected_after_refund");
  const subscriptionCode=String(subscriptionPayload.data.subscription_code);
  const scheduledBundle=await encryptAuthorizationBundle(eliteAdmin,{authorization_code:String(authorization.authorization_code),subscription_email_token:String(subscriptionPayload.data.email_token)});
  const {error:secureScheduleError}=await eliteAdmin.from("elite_paystack_authorizations").update({
   authorization_ciphertext:scheduledBundle.ciphertext,authorization_iv:scheduledBundle.iv,
   paystack_subscription_code:subscriptionCode,paystack_customer_code:String(customer.customer_code),
   subscription_status:"scheduled",refund_status:String(refundPayload?.data?.status??"pending"),
   refund_reference:refundReference||null,updated_at:new Date().toISOString()
  }).eq("checkout_reference",tokenRow.checkout_reference);
  if(secureScheduleError)throw secureScheduleError;
  const now=new Date().toISOString();
  const {error:tokenUpdateError}=await eliteAdmin.from("elite_agency_authorizations").update({
   status:"scheduled",refund_status:String(refundPayload?.data?.status??"pending"),refund_reference:refundReference||null,
   paystack_customer_code:String(customer.customer_code),
   paystack_subscription_code:subscriptionCode,subscription_start_at:startAt.toISOString(),
   metadata:{...(tokenRow.metadata??{}),authorization_reusable:true,tokenization_paid_at:verified?.paid_at??now,refund_response_status:refundPayload?.data?.status??null}
  ,updated_at:now}).eq("id",tokenRow.id);
  if(tokenUpdateError)throw tokenUpdateError;
  const {data:checkout,error:checkoutLookupError}=await eliteAdmin.from("elite_media_checkouts").select("metadata").eq("reference",tokenRow.checkout_reference).maybeSingle();
  if(checkoutLookupError)throw checkoutLookupError;
  const {error:checkoutUpdateError}=await eliteAdmin.from("elite_media_checkouts").update({
   paystack_subscription_code:subscriptionCode,status:"pending",
   metadata:{...(checkout?.metadata??{}),paystack_subscription_code:subscriptionCode,subscription_status:"pending",subscription_start_at:startAt.toISOString(),tokenization_reference:tokenRef,tokenization_refund_reference:refundReference||null}
  ,updated_at:now}).eq("reference",tokenRow.checkout_reference);
  if(checkoutUpdateError)throw checkoutUpdateError;
  const {data:subscriber,error:subscriberLookupError}=await eliteAdmin.from("resoflex_subscribers").select("metadata").eq("reference",tokenRow.checkout_reference).maybeSingle();
  if(subscriberLookupError)throw subscriberLookupError;
  const {error:subscriberUpdateError}=await eliteAdmin.from("resoflex_subscribers").update({metadata:{...(subscriber?.metadata??{}),paystack_subscription_code:subscriptionCode,subscription_status:"pending",subscription_start_at:startAt.toISOString()},updated_at:now}).eq("reference",tokenRow.checkout_reference);
  if(subscriberUpdateError)throw subscriberUpdateError;
  return json({received:true,agency_tokenization:"refund_initiated_subscription_scheduled",subscription_start_at:startAt.toISOString()});
 }catch(tokenizationError){
  console.error("Agency tokenization processing requires reconciliation",{reference:tokenRef,error:String(tokenizationError)});
  await eliteAdmin.from("elite_agency_authorizations").update({status:"manual_review",metadata:{...(tokenRow.metadata??{}),processing_error:String(tokenizationError)},updated_at:new Date().toISOString()}).eq("id",tokenRow.id);
  return json({error:"Agency authorization requires manual reconciliation"},500);
 }
}
if(event.event==="subscription.create"){
 if(eliteSubscriptionCode&&elitePlanCode&&eliteEmail){
  let checkoutReference=String(eliteData?.reference??eliteData?.metadata?.checkout_reference??"").trim();
  const eventRsid=String(eliteData?.metadata?.rsid??"").trim();
  if(!checkoutReference&&eventRsid){
   const {data:s,error}=await eliteAdmin.from("resoflex_subscribers").select("reference").eq("rsid",eventRsid).maybeSingle();
   if(error)throw error;
   checkoutReference=String(s?.reference??"");
  }
  let c:any=null;
  if(checkoutReference){
   const {data,error}=await eliteAdmin.from("elite_media_checkouts").select("reference,metadata,auth_user_id,offer_slug,status").eq("reference",checkoutReference).eq("email",eliteEmail).eq("paystack_plan_code",elitePlanCode).maybeSingle();
   if(error)throw error;
   c=data;
  }else{
   const recentCutoff=new Date(Date.now()-72*60*60*1000).toISOString();
   const {data:candidates,error}=await eliteAdmin.from("elite_media_checkouts").select("reference,metadata,auth_user_id,offer_slug,status").eq("email",eliteEmail).eq("paystack_plan_code",elitePlanCode).in("status",["pending","paid","active"]).gte("created_at",recentCutoff).order("created_at",{ascending:false}).limit(2);
   if(error)throw error;
   if(candidates?.length===1)c=candidates[0];
   else if((candidates?.length??0)>1)console.warn("Paystack subscription.create not linked: multiple matching Elite checkouts", {planCode:elitePlanCode,email:eliteEmail});
  }
  if(c){
   const alreadyCharged=["paid","active"].includes(String(c.status));
   const subscriptionStatus=alreadyCharged?"active":"pending";
   const now=new Date().toISOString();
   const meta={...(c.metadata??{}),paystack_subscription_code:eliteSubscriptionCode,subscription_status:subscriptionStatus};
   const {error:e}=await eliteAdmin.from("elite_media_checkouts").update({paystack_subscription_code:eliteSubscriptionCode,status:alreadyCharged?"active":"pending",metadata:meta,updated_at:now}).eq("reference",c.reference);
   if(e)throw e;
   const {data:s,error:subscriberLookupError}=await eliteAdmin.from("resoflex_subscribers").select("metadata,user_id").eq("reference",c.reference).maybeSingle();
   if(subscriberLookupError)throw subscriberLookupError;
   if(s){
    const {error:subscriberUpdateError}=await eliteAdmin.from("resoflex_subscribers").update({metadata:{...(s.metadata??{}),paystack_subscription_code:eliteSubscriptionCode,subscription_status:subscriptionStatus},updated_at:now}).eq("reference",c.reference);
    if(subscriberUpdateError)throw subscriberUpdateError;
   }
   if(alreadyCharged)await syncEliteRequest(c.auth_user_id??s?.user_id??null,c.offer_slug,"active",c.reference);
  }
 }
 return json({received:true,elite_subscription:"processed"});
}
if(event.event==="subscription.disable"||event.event==="subscription.not_renew"||event.event==="invoice.payment_failed"){
 const status=event.event==="subscription.disable"?"cancelled":event.event==="subscription.not_renew"?"non_renewing":"past_due";
 if(eliteSubscriptionCode){const {data:c,error}=await eliteAdmin.from("elite_media_checkouts").select("reference,metadata,auth_user_id,offer_slug").eq("paystack_subscription_code",eliteSubscriptionCode).maybeSingle();if(error)throw error;if(c){const now=new Date().toISOString();const {error:updateError}=await eliteAdmin.from("elite_media_checkouts").update({status,metadata:{...(c.metadata??{}),subscription_status:status},updated_at:now}).eq("reference",c.reference);if(updateError)throw updateError;await eliteAdmin.from("elite_agency_authorizations").update({status,updated_at:now}).eq("paystack_subscription_code",eliteSubscriptionCode);const {data:s,error:subscriberLookupError}=await eliteAdmin.from("resoflex_subscribers").select("user_id").eq("reference",c.reference).maybeSingle();if(subscriberLookupError)throw subscriberLookupError;await syncEliteRequest(c.auth_user_id??s?.user_id??null,c.offer_slug,status,c.reference);}}
 return json({received:true,elite_subscription_status:status});
}
if(event.event==="charge.success"&&typeof eliteData?.reference==="string"){
 const {data:initial}=await eliteAdmin.from("resoflex_subscribers").select("reference").eq("reference",eliteData.reference).maybeSingle();
 if(!initial){
  let {data:c,error}=eliteSubscriptionCode?await eliteAdmin.from("elite_media_checkouts").select("reference,email,amount_ngn,offer_name,offer_slug,metadata,status,auth_user_id").eq("paystack_subscription_code",eliteSubscriptionCode).maybeSingle():{data:null,error:null};
  if(error)throw error;
  if(!c&&elitePlanCode&&eliteEmail){const q=await eliteAdmin.from("elite_media_checkouts").select("reference,email,amount_ngn,offer_name,offer_slug,metadata,status,auth_user_id").eq("paystack_plan_code",elitePlanCode).eq("email",eliteEmail).in("status",["active","paid"]).limit(2);if(q.error)throw q.error;if(q.data?.length===1)c=q.data[0];else if((q.data?.length??0)>1)return json({error:"Ambiguous Elite subscription payment mapping; manual reconciliation required"},409);}
  if(c){const amount=Number(eliteData.amount),expected=Number(c.amount_ngn)*100;if(eliteData.status!=="success"||eliteData.currency!=="NGN"||amount!==expected||String(eliteData.customer?.email??"").trim().toLowerCase()!==c.email)return json({error:"Elite renewal payment verification mismatch"},422);const now=new Date().toISOString();const {data:s}=await eliteAdmin.from("resoflex_subscribers").select("rsid,user_id").eq("reference",c.reference).maybeSingle();const {error:e}=await eliteAdmin.from("payments").upsert({user_id:s?.user_id??null,amount:amount/100,currency:"NGN",status:"success",plan_type:c.offer_name,paystack_ref:String(eliteData.reference),rsid:String(s?.rsid??c.reference),customer_email:c.email,product_sku:"ELITE-"+String(c.offer_slug).toUpperCase(),funnel_origin:"elite_media",gross_amount:amount,gateway_fee:Math.max(0,Number(eliteData.fees??0)),net_amount:Math.max(0,amount-Number(eliteData.fees??0)),settlement_status:"pending",reconciled:false,paid_at:eliteData.paid_at??now,metadata:{...(c.metadata??{}),renewal:true,paystack_subscription_code:eliteSubscriptionCode||c.metadata?.paystack_subscription_code}},{onConflict:"paystack_ref"});if(e)throw e;await eliteAdmin.from("elite_media_checkouts").update({status:"active",paid_at:eliteData.paid_at??now,updated_at:now}).eq("reference",c.reference);await syncEliteRequest(c.auth_user_id??s?.user_id??null,c.offer_slug,"active",c.reference);return json({received:true,elite_renewal:"recorded"});}
 }
}const reference=typeof event?.data?.reference==="string"?event.data.reference.trim():null;if(!reference)return json({received:true});const admin=createClient(Deno.env.get("SUPABASE_URL")??"",Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??"");const eventType=String(event.event??"unknown");const{data:processing,error:processingLookupError}=await admin.from("payment_event_processing").select("id,status,attempt_count").eq("paystack_ref",reference).eq("event_key",eventType).maybeSingle();if(processingLookupError)throw processingLookupError;if(processing?.status==="completed")return json({received:true,duplicate:true});let processingId:string;if(processing){processingId=processing.id;const{error}=await admin.from("payment_event_processing").update({status:"processing",attempt_count:Number(processing.attempt_count??0)+1,last_error:null,updated_at:new Date().toISOString()}).eq("id",processingId);if(error)throw error;}else{const{data:createdProcessing,error:processingInsertError}=await admin.from("payment_event_processing").insert({paystack_ref:reference,event_key:eventType,event_type:eventType,status:"processing",attempt_count:1,updated_at:new Date().toISOString()}).select("id").single();if(processingInsertError){if(processingInsertError.code!=="23505")throw processingInsertError;const{data:raceRow,error:raceError}=await admin.from("payment_event_processing").select("id,status,attempt_count").eq("paystack_ref",reference).eq("event_key",eventType).single();if(raceError)throw raceError;if(raceRow.status==="completed")return json({received:true,duplicate:true});processingId=raceRow.id;const{error}=await admin.from("payment_event_processing").update({status:"processing",attempt_count:Number(raceRow.attempt_count??0)+1,last_error:null,updated_at:new Date().toISOString()}).eq("id",processingId);if(error)throw error;}else processingId=createdProcessing.id;}const{data:existingEvent,error:eventLookupError}=await admin.from("payment_events").select("id").eq("paystack_ref",reference).eq("event",eventType).maybeSingle();if(eventLookupError)throw eventLookupError;if(!existingEvent){const{error:eventInsertError}=await admin.from("payment_events").insert({paystack_ref:reference,event:eventType,payload:event,processed:false,signature_verified:true,source:"paystack"});if(eventInsertError)throw eventInsertError;}if(event.event==="charge.success"){const data=event.data??{},metadata=data.metadata??{};const isResoFitCheckout=metadata.checkout_channel==="paystack_direct"||typeof metadata.sku==="string";if(!isResoFitCheckout){const{error:ignoredCompleteError}=await admin.from("payment_event_processing").update({status:"completed",processed_at:new Date().toISOString(),updated_at:new Date().toISOString(),last_error:null}).eq("id",processingId);if(ignoredCompleteError)throw ignoredCompleteError;return json({received:true,ignored:true});}const{subscriber,error:subscriberError}=await (async()=>{const r=await admin.from("resoflex_subscribers").select("id,rsid,email,product_id,product_name,amount_paid,payment_status,user_id,metadata").eq("reference",reference).maybeSingle();return{subscriber:r.data,error:r.error}})();if(subscriberError)throw subscriberError;if(!subscriber)return json({error:"Order context not found; retry required"},500);const expectedKobo=Math.round(Number(subscriber.amount_paid)*100),receivedKobo=Number(data.amount),customerEmail=String(data.customer?.email??"").trim().toLowerCase(),emailMatches=!customerEmail||customerEmail===String(subscriber.email).trim().toLowerCase();if(data.status!=="success"||data.currency!=="NGN"||!Number.isFinite(receivedKobo)||receivedKobo!==expectedKobo||!emailMatches)return json({error:"Payment verification mismatch; retry required"},422);const paidAt=data.paid_at??new Date().toISOString(),email=customerEmail||subscriber.email,now=new Date().toISOString(),gatewayFeeKobo=Math.max(0,Number(data.fees??0)),netKobo=Math.max(0,receivedKobo-gatewayFeeKobo);const{subscriberUpdateError}=await (async()=>({subscriberUpdateError:(await admin.from("resoflex_subscribers").update({payment_status:"success",updated_at:now}).eq("id",subscriber.id).neq("payment_status","success")).error}))();if(subscriberUpdateError)throw subscriberUpdateError;const{error:paymentError}=await admin.from("payments").upsert({user_id:subscriber.user_id??null,amount:receivedKobo/100,currency:"NGN",status:"success",plan_type:subscriber.product_name,paystack_ref:reference,rsid:subscriber.rsid,customer_email:email,product_sku:subscriber.product_id,funnel_origin:metadata.funnel_origin??"resoflex_shop",gross_amount:receivedKobo,gateway_fee:gatewayFeeKobo,net_amount:netKobo,paid_at:paidAt,gateway_response:data.gateway_response??null,reconciled:true,reconciled_at:now,settlement_status:"pending",metadata:{...metadata,ledger_units:{amount:"NGN",gross_amount:"kobo",gateway_fee:"kobo",net_amount:"kobo"}}},{onConflict:"paystack_ref"});if(paymentError)throw paymentError;
if(metadata.checkout_channel==="elite_media_paystack"){
 const {data:eliteCheckout,error:eliteCheckoutLookupError}=await admin.from("elite_media_checkouts").select("auth_user_id,offer_slug,status,metadata,paystack_subscription_code").eq("reference",reference).maybeSingle();
 if(eliteCheckoutLookupError)throw eliteCheckoutLookupError;
 const subscriptionCode=eliteSubscriptionCode||eliteCheckout?.paystack_subscription_code||eliteCheckout?.metadata?.paystack_subscription_code||null;
 const checkoutStatus=subscriptionCode?"active":"paid";
 const checkoutMetadata={...(eliteCheckout?.metadata??{}),...(subscriptionCode?{paystack_subscription_code:subscriptionCode,subscription_status:"active"}:{})};
 const checkoutPatch:Record<string,unknown>={status:checkoutStatus,paid_at:paidAt,updated_at:now,metadata:checkoutMetadata};
 if(subscriptionCode)checkoutPatch.paystack_subscription_code=subscriptionCode;
 const {error:eliteCheckoutUpdateError}=await admin.from("elite_media_checkouts").update(checkoutPatch).eq("reference",reference).neq("status","cancelled");
 if(eliteCheckoutUpdateError)throw eliteCheckoutUpdateError;
 if(subscriptionCode){
  const {error:subscriberMetadataError}=await admin.from("resoflex_subscribers").update({metadata:{...(subscriber.metadata??{}),paystack_subscription_code:subscriptionCode,subscription_status:"active"},updated_at:now}).eq("id",subscriber.id);
  if(subscriberMetadataError)throw subscriberMetadataError;
 }
 if(eliteCheckout && eliteCheckout.status!=="cancelled" && ["paid","active"].includes(checkoutStatus))await syncEliteRequest(eliteCheckout.auth_user_id??subscriber.user_id??null,eliteCheckout.offer_slug,"active",reference);
}
const{error:revenueError}=await admin.from("revenue_events").upsert({payment_reference:reference,amount:receivedKobo/100,currency:"NGN",email,product_slug:subscriber.product_id,rsid:subscriber.rsid,status:"success",campaign:metadata.utm_campaign??metadata.campaign??null,utm:{source:metadata.utm_source??null,medium:metadata.utm_medium??null,campaign:metadata.utm_campaign??null,term:metadata.utm_term??null,content:metadata.utm_content??null}},{onConflict:"payment_reference"});if(revenueError)throw revenueError;
// Close the existing attribution chain on verified Paystack success.
const attributionFilter=admin.from("campaign_attribution").update({
  order_id:reference,
  revenue_ngn:receivedKobo/100,
  contribution_margin_ngn:metadata.gross_margin_ngn??null
}).eq("checkout_id",reference);
const {error:attributionUpdateError}=await attributionFilter;
if(attributionUpdateError)throw attributionUpdateError;
const {data:existingConversion,error:conversionLookupError}=await admin.from("conversion_events")
  .select("id").eq("event_name","purchase").eq("order_id",reference).maybeSingle();
if(conversionLookupError)throw conversionLookupError;
if(!existingConversion){
  const {error:conversionError}=await admin.from("conversion_events").insert({
    event_name:"purchase",
    session_id:typeof metadata.session_id==="string"?metadata.session_id:null,
    anonymous_id:null,
    user_id:subscriber.user_id??null,
    recommendation_id:null,
    product_id:subscriber.product_id,
    checkout_id:reference,
    order_id:reference,
    value_ngn:receivedKobo/100,
    metadata:{rsid:subscriber.rsid,utm:{source:metadata.utm_source??null,medium:metadata.utm_medium??null,campaign:metadata.utm_campaign??null,term:metadata.utm_term??null,content:metadata.utm_content??null},funnel_origin:metadata.funnel_origin??"resoflex_shop"},
    occurred_at:paidAt
  });
  if(conversionError)throw conversionError;
}const{error:eventLedgerError}=await admin.from("resofit_events").upsert({event_name:"payment.succeeded",contract_version:"1.0",occurred_at:paidAt,source_system:"paystack-webhook",adapter:"paystack",idempotency_key:`paystack:payment.succeeded:${reference}`,correlation_id:subscriber.rsid??reference,rsid:subscriber.rsid??null,funnel_origin:metadata.funnel_origin??"resoflex_shop",utm:{source:metadata.utm_source??null,medium:metadata.utm_medium??null,campaign:metadata.utm_campaign??null,term:metadata.utm_term??null,content:metadata.utm_content??null},payload:{payment_reference:reference,amount:receivedKobo/100,currency:data.currency,product_sku:subscriber.product_id,product_name:subscriber.product_name,customer_email:email,gateway_response:data.gateway_response??null}},{onConflict:"idempotency_key"});if(eventLedgerError)throw eventLedgerError;if(metadata.upsell===true&&typeof metadata.productId==="string"){const{data:upsellSubscriber,error:upsellLookupError}=await admin.from("resoflex_subscribers").select("id").eq("rsid",metadata.rsid??"").maybeSingle();if(upsellLookupError)throw upsellLookupError;if(upsellSubscriber){const{error:upsellError}=await admin.from("resoflex_upsells").update({payment_status:"success",amount_paid:receivedKobo,paystack_ref:reference}).eq("subscriber_id",upsellSubscriber.id).eq("product_id",metadata.productId).neq("payment_status","success");if(upsellError)throw upsellError;}}const marketingConsent=metadata.marketing_consent===true;
const {data:pixelIdFromVault}=await admin.rpc("chatb2k_get_runtime_secret",{p_name:"TIKTOK_PIXEL_ID"});
const tiktokPixelId=Deno.env.get("TIKTOK_PIXEL_ID")??String(pixelIdFromVault??"");
const tiktokResult=marketingConsent?await sendTikTokPurchase({reference,email,ttclid:typeof metadata.ttclid==="string"?metadata.ttclid:null,amount:receivedKobo/100,currency:String(data.currency??"NGN"),sku:String(subscriber.product_id??""),productName:String(subscriber.product_name??"")},tiktokPixelId):{sent:true,skipped:true,reason:"marketing_consent_not_granted"};
if(marketingConsent&&!tiktokResult.sent){const requestId=`tiktok:purchase:${reference}`;const{error:queueError}=await admin.from("payment_event_queue").upsert({request_id:requestId,event_type:"tiktok_purchase",paystack_reference:reference,payload:('payload' in tiktokResult ? tiktokResult.payload : {}),status:"pending",attempts:0,last_error:String(tiktokResult.reason??"tiktok_delivery_failed")},{onConflict:"request_id",ignoreDuplicates:true});if(queueError)console.error("TikTok retry queue persistence failed",{reference,error:queueError.message});else console.warn("TikTok Purchase queued for ChatB2K retry",{reference,reason:tiktokResult.reason??"unknown"});}}const{error:processedError}=await admin.from("payment_event_processing").update({status:"completed",processed_at:new Date().toISOString(),updated_at:new Date().toISOString(),last_error:null}).eq("id",processingId);if(processedError)throw processedError;return json({received:true});}catch(error){console.error("Webhook processing failed",error);return json({error:"Webhook processing failed"},500);}});

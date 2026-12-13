import { createClient } from "npm:@supabase/supabase-js@2";
const admin=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
const PAYSTACK_SECRET_KEY=Deno.env.get("PAYSTACK_SECRET_KEY")??"";
const origins=new Set(["https://elite.resofit.fit","https://elite101.vercel.app"]);
async function verifyPaystack(reference:string){
 if(!PAYSTACK_SECRET_KEY.startsWith("sk_live_"))throw new Error("live_paystack_not_configured");
 const response=await fetch("https://api.paystack.co/transaction/verify/"+encodeURIComponent(reference),{
  method:"GET",headers:{authorization:"Bearer "+PAYSTACK_SECRET_KEY,accept:"application/json"},
  signal:AbortSignal.timeout(15000)
 });
 const payload=await response.json().catch(()=>null);
 if(!response.ok||payload?.status!==true||!payload?.data)throw new Error("paystack_verification_unavailable");
 return payload.data;
}
Deno.serve(async(req:Request)=>{
 const reqOrigin=(req.headers.get("origin")??"").replace(/\/$/,"");
 const origin=origins.has(reqOrigin)?reqOrigin:"https://elite.resofit.fit";
 const headers={"Content-Type":"application/json","Cache-Control":"no-store","Access-Control-Allow-Origin":origin,"Vary":"Origin","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return new Response(JSON.stringify({error:"method_not_allowed"}),{status:405,headers});
 try{
  const bearer=req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if(!bearer)return new Response(JSON.stringify({error:"verified_account_required"}),{status:401,headers});
  const {data:{user},error:authError}=await admin.auth.getUser(bearer);
  if(authError||!user)return new Response(JSON.stringify({error:"verified_account_required"}),{status:401,headers});
  const body=await req.json();const reference=String(body?.reference??"").trim();
  if(!/^ELITE-[A-Z0-9-]{12,80}$/i.test(reference))return new Response(JSON.stringify({error:"invalid_reference"}),{status:400,headers});
  const {data:checkout,error}=await admin.from("elite_media_checkouts")
   .select("status,offer_name,offer_slug,amount_ngn,billing_interval,paid_at,updated_at,metadata,auth_user_id,email")
   .eq("reference",reference).maybeSingle();
  if(error)throw error;
  if(!checkout||checkout.auth_user_id!==user.id)return new Response(JSON.stringify({error:"checkout_not_found"}),{status:404,headers});

  let currentStatus=checkout.status;
  let currentUpdatedAt=checkout.updated_at;
  let gatewayVerification:string|null=null;
  let gatewayTransactionStatus:string|null=null;
  if(checkout.metadata?.checkout_channel==="elite_agency_card_auth"&&currentStatus==="authorization_pending"){
   const lastCheck=Date.parse(String(checkout.metadata?.paystack_status_checked_at??""));
   if(Number.isFinite(lastCheck)&&Date.now()-lastCheck<30000){
    gatewayVerification="recently_checked";
   }else{
    const checkedAt=new Date().toISOString();
    const {error:checkStampError}=await admin.from("elite_media_checkouts").update({
     metadata:{...(checkout.metadata??{}),paystack_status_checked_at:checkedAt},updated_at:checkedAt
    }).eq("reference",reference).eq("auth_user_id",user.id).eq("status","authorization_pending");
    if(checkStampError)throw checkStampError;
    currentUpdatedAt=checkedAt;
    let verified:any=null;
    try{
     verified=await verifyPaystack(reference);
    }catch(verificationError){
     // Persist only a sanitized classification; never store provider payloads or secrets.
     const auditAt=new Date().toISOString();
     const {error:auditError}=await admin.from("elite_media_checkouts").update({
      metadata:{...(checkout.metadata??{}),paystack_status_checked_at:auditAt,
       paystack_verification_result:"verification_unavailable",
       paystack_verification_error_code:String(verificationError).includes("live_paystack_not_configured")?"configuration_unavailable":"provider_unavailable"}
     }).eq("reference",reference).eq("auth_user_id",user.id).eq("status","authorization_pending");
     if(auditError)throw auditError;
     gatewayVerification="verification_unavailable";
    }
    if(verified){
     const expectedKobo=Number(checkout.metadata?.authorization_amount_kobo);
     const verifiedEmail=String(verified.customer?.email??"").trim().toLowerCase();
     const expectedEmail=String(checkout.email??"").trim().toLowerCase();
     const identityMatches=String(verified.reference??"")===reference&&verified.currency==="NGN"&&
      Number.isSafeInteger(expectedKobo)&&expectedKobo>0&&Number(verified.amount)===expectedKobo&&
      Boolean(expectedEmail)&&verifiedEmail===expectedEmail;
     gatewayTransactionStatus=String(verified.status??"").toLowerCase();
     const auditAt=new Date().toISOString();
     const auditResult=identityMatches?"verified":"identity_mismatch";
     const auditMetadata:any={...(checkout.metadata??{}),paystack_status_checked_at:auditAt,
      paystack_verification_result:auditResult,paystack_verification_error_code:null};
     if(identityMatches)auditMetadata.paystack_verified_status=gatewayTransactionStatus||"unknown";
     else delete auditMetadata.paystack_verified_status;
     const {error:auditError}=await admin.from("elite_media_checkouts").update({
      metadata:auditMetadata
     }).eq("reference",reference).eq("auth_user_id",user.id).eq("status","authorization_pending");
     if(auditError)throw auditError;
     if(!identityMatches){
      gatewayVerification="mismatch";
     }else{
    if(gatewayTransactionStatus==="failed"||gatewayTransactionStatus==="abandoned"){
     const now=new Date().toISOString();
     const {data:updated,error:updateError}=await admin.from("elite_media_checkouts").update({
      status:"authorization_failed",
      metadata:{...(checkout.metadata??{}),paystack_verification_result:"verified",paystack_verification_error_code:null,paystack_verified_status:gatewayTransactionStatus,paystack_verified_at:now,paystack_status_checked_at:now},
      updated_at:now
     }).eq("reference",reference).eq("auth_user_id",user.id).eq("status","authorization_pending").select("status").maybeSingle();
     if(updateError)throw updateError;
     if(updated){
      const {error:subscriberError}=await admin.from("resoflex_subscribers").update({
       payment_status:"failed",updated_at:now
      }).eq("reference",reference).neq("payment_status","success");
      if(subscriberError)throw subscriberError;
      const {data:payment,error:paymentLookupError}=await admin.from("payments").select("id,metadata,status")
       .eq("paystack_ref",reference).maybeSingle();
      if(paymentLookupError)throw paymentLookupError;
      if(payment&&payment.status!=="success"){
       const {error:paymentUpdateError}=await admin.from("payments").update({
        status:"failed",reconciled:true,reconciled_at:now,
        metadata:{...(payment.metadata??{}),paystack_verified_status:gatewayTransactionStatus,paystack_verified_at:now}
       }).eq("id",payment.id).neq("status","success");
       if(paymentUpdateError)throw paymentUpdateError;
      }
      currentStatus="authorization_failed";
      currentUpdatedAt=now;
      gatewayVerification="verified_failure_reconciled";
     }else{
      const {data:latest,error:latestError}=await admin.from("elite_media_checkouts")
       .select("status").eq("reference",reference).maybeSingle();
      if(latestError)throw latestError;
      currentStatus=latest?.status??currentStatus;
      gatewayVerification="concurrent_status_change";
     }
    }else if(gatewayTransactionStatus==="success"){
     // A successful refundable card authorization is not a paid subscription.
     // The signed Paystack webhook owns refund and subscription side effects.
     gatewayVerification="success_waiting_for_signed_webhook";
    }else{
     gatewayVerification="still_pending";
    }
    }
   }
   }
  }
  const {data:authorization,error:authorizationError}=await admin.from("elite_paystack_authorizations")
   .select("refund_status,subscription_status,trial_started_at,first_charge_at")
   .eq("checkout_reference",reference).maybeSingle();
  if(authorizationError)throw authorizationError;
  return new Response(JSON.stringify({
   status:currentStatus,offer_name:checkout.offer_name,amount_ngn:checkout.amount_ngn,currency:"NGN",
   billing_interval:checkout.billing_interval,paid_at:checkout.paid_at,updated_at:currentUpdatedAt,
   authorization_amount_ngn:checkout.metadata?.authorization_amount_ngn??null,
   refund_status:authorization?.refund_status??null,subscription_status:authorization?.subscription_status??null,
   trial_started_at:authorization?.trial_started_at??null,first_charge_at:authorization?.first_charge_at??null,
   gateway_verification:gatewayVerification,gateway_transaction_status:gatewayTransactionStatus
  }),{status:200,headers});
 }catch(e){
  console.error("elite-media-checkout-status",String(e));
  return new Response(JSON.stringify({error:"status_unavailable"}),{status:503,headers});
 }
});
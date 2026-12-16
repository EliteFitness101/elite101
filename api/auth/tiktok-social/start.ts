import { createHash, randomBytes } from "node:crypto";
import { currentUser, fail, oauthMetadata, redirectUri, registerClient, stateHash, SOCIAL_RESOURCE, supabase } from "../../../lib/server/tiktok-social-oauth.js";

export default async function handler(req:any,res:any) {
  res.setHeader("Cache-Control","no-store");
  if(req.method!=="POST"){res.setHeader("Allow","POST");return res.status(405).json({error:"method_not_allowed"});}
  try {
    const actor=await currentUser(req),meta=await oauthMetadata(),uri=redirectUri();
    const clientId=await registerClient(meta,uri);
    const state=randomBytes(32).toString("base64url"),verifier=randomBytes(48).toString("base64url");
    const challenge=createHash("sha256").update(verifier).digest("base64url");
    const db=supabase();
    const pending=await fetch(db.url+"/rest/v1/chatb2k_tiktok_mcp_oauth_pending",{
      method:"POST",headers:{apikey:db.key,authorization:"Bearer "+db.key,"content-type":"application/json",Prefer:"return=minimal"},
      body:JSON.stringify({
        state_hash:stateHash(state),provider:"social",code_verifier:verifier,client_id:clientId,redirect_uri:uri,
        authorization_endpoint:meta.authorization_endpoint,token_endpoint:meta.token_endpoint,resource:SOCIAL_RESOURCE,
        actor_user_id:actor.id,actor_email:actor.email,expires_at:new Date(Date.now()+10*60*1000).toISOString()
      })
    });
    if(!pending.ok) throw new Error("TikTok OAuth state could not be persisted in the existing ChatB2K state registry.");
    const authorization=new URL(meta.authorization_endpoint);
    authorization.searchParams.set("response_type","code");
    authorization.searchParams.set("resource",SOCIAL_RESOURCE);
    authorization.searchParams.set("client_id",clientId);
    authorization.searchParams.set("redirect_uri",uri);
    authorization.searchParams.set("state",state);
    authorization.searchParams.set("code_challenge",challenge);
    authorization.searchParams.set("code_challenge_method","S256");
    return res.status(200).json({authorizationUrl:authorization.toString()});
  } catch(e) { return fail(res,e); }
}

import { createHash, randomBytes } from "node:crypto";
import { currentUser, fail, getClient, oauthMetadata, redirectUri, stateCookie, SOCIAL_RESOURCE, supabase } from "../../../lib/server/tiktok-social-oauth.js";

export default async function handler(req:any,res:any) {
  res.setHeader("Cache-Control","no-store");
  if(req.method!=="POST"){res.setHeader("Allow","POST");return res.status(405).json({error:"method_not_allowed"});}
  try {
    await currentUser(req);
    const meta=await oauthMetadata();
    const clientId=await getClient(meta);
    const state=randomBytes(32).toString("base64url");
    const verifier=randomBytes(48).toString("base64url");
    const challenge=createHash("sha256").update(verifier).digest("base64url");
    const authorization=new URL(meta.authorization_endpoint);
    authorization.searchParams.set("response_type","code");
    authorization.searchParams.set("resource",SOCIAL_RESOURCE);
    authorization.searchParams.set("client_id",clientId);
    authorization.searchParams.set("redirect_uri",redirectUri());
    authorization.searchParams.set("state",state);
    authorization.searchParams.set("code_challenge",challenge);
    authorization.searchParams.set("code_challenge_method","S256");
    const userId=await currentUser(req);
    const cookie=stateCookie(state,verifier,userId);
    res.setHeader("Set-Cookie",`tiktok_social_oauth=${cookie}; Path=/api/auth/tiktok-social; HttpOnly; Secure; SameSite=Lax; Max-Age=600`);
    return res.status(200).json({authorizationUrl:authorization.toString()});
  } catch(e) { return fail(res,e); }
}

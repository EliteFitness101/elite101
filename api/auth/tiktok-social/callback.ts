import { encryptTokens, exchangeCode, fail, oauthMetadata, redirectUri, stateHash, supabase, TikTokSocialError } from "../../../lib/server/tiktok-social-oauth.js";

function finish(res:any,status:string) {
  res.setHeader("Cache-Control","no-store");res.setHeader("Referrer-Policy","no-referrer");
  return res.redirect(302,"/brand-growth?tiktok_social_oauth="+encodeURIComponent(status));
}
export default async function handler(req:any,res:any) {
  res.setHeader("Cache-Control","no-store");res.setHeader("Referrer-Policy","no-referrer");
  if(req.method!=="GET"){res.setHeader("Allow","GET");return res.status(405).json({error:"method_not_allowed"});}
  const q=req.query||{},state=typeof q.state==="string"?q.state:"",code=typeof q.code==="string"?q.code:"";
  if(!state)return finish(res,"state_invalid");
  try {
    const db=supabase(),hash=stateHash(state),now=new Date().toISOString();
    const query="?state_hash=eq."+encodeURIComponent(hash)+"&provider=eq.social&consumed_at=is.null&expires_at=gt."+encodeURIComponent(now)+"&select=state_hash,code_verifier,client_id,redirect_uri,authorization_endpoint,token_endpoint,resource,actor_user_id,actor_email&limit=1";
    const lookup=await fetch(db.url+"/rest/v1/chatb2k_tiktok_mcp_oauth_pending"+query,{headers:{apikey:db.key,authorization:"Bearer "+db.key}});
    const rows=await lookup.json().catch(()=>[]);
    const pending=Array.isArray(rows)?rows[0]:null;
    if(!lookup.ok||!pending)return finish(res,"state_invalid");
    const consumed=await fetch(db.url+"/rest/v1/chatb2k_tiktok_mcp_oauth_pending?state_hash=eq."+encodeURIComponent(hash)+"&provider=eq.social&consumed_at=is.null&expires_at=gt."+encodeURIComponent(now),{
      method:"PATCH",headers:{apikey:db.key,authorization:"Bearer "+db.key,"content-type":"application/json",Prefer:"return=representation"},
      body:JSON.stringify({consumed_at:now})
    });
    const consumedRows=await consumed.json().catch(()=>[]);
    if(!consumed.ok||!Array.isArray(consumedRows)||consumedRows.length!==1)return finish(res,"state_replayed");
    if(q.error)return finish(res,"authorization_denied");
    if(!code)return finish(res,"code_missing");
    const uri=redirectUri();
    if(pending.redirect_uri!==uri||pending.resource!=="https://business-api.tiktok.com/open_mcp/tt-ads-mcp-organic-social")
      throw new TikTokSocialError(409,"Stored TikTok OAuth transaction does not match this Social MCP callback.");
    const meta=await oauthMetadata();
    if(meta.token_endpoint!==pending.token_endpoint||meta.authorization_endpoint!==pending.authorization_endpoint)
      throw new TikTokSocialError(409,"TikTok OAuth metadata changed during authorization; restart connection.");
    const tokens=await exchangeCode(meta,pending.client_id,code,pending.code_verifier,uri);
    const encrypted=encryptTokens({...tokens,client_id:pending.client_id,resource:pending.resource,obtained_at:new Date().toISOString()});
    const accessExpiry=new Date(Date.now()+Number(tokens.expires_in||86400)*1000).toISOString();
    const refreshExpiry=new Date(Date.now()+Number(tokens.refresh_token_expires_in||31536000)*1000).toISOString();
    const saved=await fetch(db.url+"/rest/v1/chatb2k_tiktok_mcp_social_connections",{
      method:"POST",headers:{apikey:db.key,authorization:"Bearer "+db.key,"content-type":"application/json",Prefer:"return=representation"},
      body:JSON.stringify({
        user_id:pending.actor_user_id,provider:"social",account_label:"TikTok Social account",scopes:String(tokens.scope||"").split(/\s+/).filter(Boolean),
        client_id:pending.client_id,resource:pending.resource,...encrypted,token_expires_at:accessExpiry,refresh_token_expires_at:refreshExpiry,
        connection_status:"connected",last_verified_at:new Date().toISOString()
      })
    });
    const connections=await saved.json().catch(()=>[]);
    if(!saved.ok||!Array.isArray(connections)||!connections[0]?.id)throw new Error("Encrypted TikTok Social credentials could not be saved.");
    return finish(res,"connected_profile_sync_pending");
  } catch(e) { return finish(res,e instanceof Error?"connection_failed":"callback_failed"); }
}

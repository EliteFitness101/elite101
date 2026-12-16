import { clearCookie, decryptTokens, encryptTokens, exchangeCode, fail, getClient, oauthMetadata, readStateCookie, supabase } from "../../../lib/server/tiktok-social-oauth.js";

function cookie(req:any,name:string) {
  const raw=String(req.headers?.cookie||"");
  for(const part of raw.split(";")){const [k,...v]=part.trim().split("=");if(k===name)return v.join("=");}
  return undefined;
}
function finish(res:any,status:string) {
  clearCookie(res);res.setHeader("Cache-Control","no-store");res.setHeader("Referrer-Policy","no-referrer");
  return res.redirect(302,`/dashboard? tiktok_social_oauth=${encodeURIComponent(status)}`.replace("? ","?"));
}
export default async function handler(req:any,res:any) {
  res.setHeader("Cache-Control","no-store");res.setHeader("Referrer-Policy","no-referrer");
  if(req.method!=="GET"){res.setHeader("Allow","GET");return res.status(405).json({error:"method_not_allowed"});}
  const saved=readStateCookie(cookie(req,"tiktok_social_oauth"));
  const q=req.query||{},state=typeof q.state==="string"?q.state:"",code=typeof q.code==="string"?q.code:"";
  if(!saved||!state||state!==saved.state)return finish(res,"state_invalid");
  if(q.error)return finish(res,"authorization_denied");
  if(!code)return finish(res,"code_missing");
  try {
    const meta=await oauthMetadata();
    const clientId=await getClient(meta);
    const tokens=await exchangeCode(meta,clientId,code,saved.verifier);
    const db=supabase();
    const scopes=String(tokens.scope||"").split(/\s+/).filter(Boolean);
    const expiresAt=new Date(Date.now()+Number(tokens.expires_in||86400)*1000).toISOString();
    const connectionResponse=await fetch(db.url+"/rest/v1/elite_social_connections",{
      method:"POST",headers:{apikey:db.key,authorization:"Bearer "+db.key,"content-type":"application/json",Prefer:"return=representation"},
      body:JSON.stringify({user_id:saved.userId,provider:"tiktok",account_label:"TikTok Social account",scopes,connection_status:"connected",token_expires_at:expiresAt,last_verified_at:new Date().toISOString()})
    });
    const connections=await connectionResponse.json().catch(()=>[]);
    const connection=Array.isArray(connections)?connections[0]:null;
    if(!connectionResponse.ok||!connection?.id) throw new Error("TikTok connection record could not be created.");
    const encrypted=encryptTokens({...tokens,client_id:clientId,obtained_at:new Date().toISOString()});
    const vaultResponse=await fetch(db.url+"/rest/v1/elite_tiktok_social_token_vault",{
      method:"POST",headers:{apikey:db.key,authorization:"Bearer "+db.key,"content-type":"application/json",Prefer:"return=representation"},
      body:JSON.stringify({user_id:saved.userId,connection_id:connection.id,...encrypted,refresh_expires_at:new Date(Date.now()+Number(tokens.refresh_token_expires_in||31536000)*1000).toISOString()})
    });
    const vaultRows=await vaultResponse.json().catch(()=>[]);
    const vault=Array.isArray(vaultRows)?vaultRows[0]:null;
    if(!vaultResponse.ok||!vault?.id) {
      await fetch(db.url+"/rest/v1/elite_social_connections?id=eq."+encodeURIComponent(connection.id),{method:"DELETE",headers:{apikey:db.key,authorization:"Bearer "+db.key}});
      throw new Error("Encrypted TikTok credentials could not be persisted; connection was rolled back.");
    }
    const update=await fetch(db.url+"/rest/v1/elite_social_connections?id=eq."+encodeURIComponent(connection.id),{
      method:"PATCH",headers:{apikey:db.key,authorization:"Bearer "+db.key,"content-type":"application/json"},
      body:JSON.stringify({token_secret_ref:vault.id})
    });
    if(!update.ok) throw new Error("TikTok token reference could not be linked to the connection.");
    return finish(res,"connected_profile_sync_pending");
  } catch(e) { return finish(res,e instanceof Error?"connection_failed":"callback_failed"); }
}

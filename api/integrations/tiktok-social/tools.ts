import { currentUser, decryptTokens, encryptTokens, fail, oauthMetadata, supabase, TikTokSocialError, SOCIAL_RESOURCE } from "../../../lib/server/tiktok-social-oauth.js";

async function refreshIfNeeded(userId:string,connectionId:string,connection:any,vault:any,db:any,meta:any) {
  const tokens=decryptTokens(vault);
  if(Number(connection.token_expires_at?new Date(connection.token_expires_at).getTime():0)>Date.now()+5*60*1000) return tokens;
  const form=new URLSearchParams({grant_type:"refresh_token",refresh_token:String(tokens.refresh_token),client_id:String(tokens.client_id)});
  const response=await fetch(meta.token_endpoint,{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:form});
  const updated=await response.json().catch(()=>({})) as Record<string,unknown>;
  if(!response.ok||typeof updated.access_token!=="string"||typeof updated.refresh_token!=="string") throw new TikTokSocialError(401,"TikTok authorization expired; reconnect this account.");
  const encrypted=encryptTokens({...tokens,...updated,client_id:tokens.client_id,obtained_at:new Date().toISOString()});
  const vaultUpdate=await fetch(db.url+"/rest/v1/elite_tiktok_social_token_vault?id=eq."+encodeURIComponent(vault.id),{method:"PATCH",headers:{apikey:db.key,authorization:"Bearer "+db.key,"content-type":"application/json"},body:JSON.stringify({...encrypted,refresh_expires_at:new Date(Date.now()+Number(updated.refresh_token_expires_in||31536000)*1000).toISOString(),updated_at:new Date().toISOString()})});
  if(!vaultUpdate.ok) throw new TikTokSocialError(503,"Refreshed TikTok credentials could not be persisted.");
  await fetch(db.url+"/rest/v1/elite_social_connections?id=eq."+encodeURIComponent(connectionId),{method:"PATCH",headers:{apikey:db.key,authorization:"Bearer "+db.key,"content-type":"application/json"},body:JSON.stringify({token_expires_at:new Date(Date.now()+Number(updated.expires_in||86400)*1000).toISOString(),last_verified_at:new Date().toISOString()})});
  return {...tokens,...updated,client_id:tokens.client_id};
}

export default async function handler(req:any,res:any) {
  res.setHeader("Cache-Control","no-store");
  if(req.method!=="POST"){res.setHeader("Allow","POST");return res.status(405).json({error:"method_not_allowed"});}
  try {
    const userId=await currentUser(req),body=req.body||{},connectionId=String(body.connection_id||""),toolName=String(body.tool_name||"");
    if(!/^[0-9a-f-]{36}$/i.test(connectionId)) throw new TikTokSocialError(400,"A valid TikTok connection ID is required.");
    const db=supabase();
    const headers={apikey:db.key,authorization:"Bearer "+db.key};
    const cr=await fetch(db.url+"/rest/v1/elite_social_connections?id=eq."+encodeURIComponent(connectionId)+"&user_id=eq."+encodeURIComponent(userId)+"&provider=eq.tiktok&connection_status=eq.connected&select=id,token_secret_ref,token_expires_at&limit=1",{headers});
    const connections=await cr.json().catch(()=>[]);
    const connection=Array.isArray(connections)?connections[0]:null;
    if(!cr.ok||!connection?.token_secret_ref) throw new TikTokSocialError(404,"Connected TikTok account not found for this user.");
    const vr=await fetch(db.url+"/rest/v1/elite_tiktok_social_token_vault?id=eq."+encodeURIComponent(connection.token_secret_ref)+"&user_id=eq."+encodeURIComponent(userId)+"&select=id,token_ciphertext,token_iv,token_tag,refresh_expires_at&limit=1",{headers});
    const vaultRows=await vr.json().catch(()=>[]);
    const vault=Array.isArray(vaultRows)?vaultRows[0]:null;
    if(!vr.ok||!vault) throw new TikTokSocialError(503,"Encrypted TikTok credentials are unavailable.");
    const meta=await oauthMetadata();
    const tokens=await refreshIfNeeded(userId,connectionId,connection,vault,db,meta);
    const mcpHeaders={Authorization:"Bearer "+String(tokens.access_token),"Content-Type":"application/json",Accept:"application/json, text/event-stream"};
    if(!toolName) {
      const list=await fetch(SOCIAL_RESOURCE,{method:"POST",headers:mcpHeaders,body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/list",params:{}})});
      const result=await list.json().catch(()=>({}));
      if(!list.ok) throw new TikTokSocialError(502,"TikTok Social tools/list request failed.");
      return res.status(200).json(result);
    }
    const listResponse=await fetch(SOCIAL_RESOURCE,{method:"POST",headers:mcpHeaders,body:JSON.stringify({jsonrpc:"2.0",id:2,method:"tools/list",params:{}})});
    const listing=await listResponse.json().catch(()=>({})) as any;
    const selected=listing?.result?.tools?.find((t:any)=>t.name===toolName);
    if(!selected) throw new TikTokSocialError(400,"Requested TikTok Social tool is not available.");
    if(selected.annotations?.readOnlyHint!==true) throw new TikTokSocialError(403,"Only read-only TikTok Social tools are enabled in this initial integration phase.");
    const call=await fetch(SOCIAL_RESOURCE,{method:"POST",headers:mcpHeaders,body:JSON.stringify({jsonrpc:"2.0",id:3,method:"tools/call",params:{name:toolName,arguments:body.arguments||{}}})});
    const result=await call.json().catch(()=>({}));
    if(!call.ok) throw new TikTokSocialError(502,"TikTok Social tool call failed.");
    return res.status(200).json(result);
  } catch(e) { return fail(res,e); }
}

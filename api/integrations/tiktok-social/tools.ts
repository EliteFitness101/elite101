import { currentUser, decryptTokens, encryptTokens, fail, oauthMetadata, supabase, TikTokSocialError, SOCIAL_RESOURCE } from "../../../lib/server/tiktok-social-oauth.js";

async function mcpJson(response:Response) {
  const type=response.headers.get("content-type")||"";
  if(type.includes("application/json")) return await response.json();
  const raw=await response.text();
  if(type.includes("text/event-stream")) {
    const events=raw.split(/\r?\n/).filter(line=>line.startsWith("data:")).map(line=>line.slice(5).trim()).filter(Boolean);
    for(let i=events.length-1;i>=0;i--){try{return JSON.parse(events[i]);}catch{}}
  }
  try{return JSON.parse(raw);}catch{return {error:"TikTok Social MCP returned an unsupported response format."};}
}
async function refreshIfNeeded(connection:any,db:any,meta:any):Promise<Record<string,unknown>> {
  const tokens=decryptTokens(connection);
  if(Number(connection.token_expires_at?new Date(connection.token_expires_at).getTime():0)>Date.now()+5*60*1000)return tokens;
  if(Number(connection.refresh_token_expires_at?new Date(connection.refresh_token_expires_at).getTime():0)<Date.now())
    throw new TikTokSocialError(401,"TikTok authorization expired; reconnect this account.");
  const form=new URLSearchParams({grant_type:"refresh_token",refresh_token:String(tokens.refresh_token),client_id:String(connection.client_id)});
  const response=await fetch(meta.token_endpoint,{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:form});
  const updated=await mcpJson(response) as Record<string,unknown>;
  if(!response.ok||typeof updated.access_token!=="string"||typeof updated.refresh_token!=="string")
    throw new TikTokSocialError(401,"TikTok authorization expired; reconnect this account.");
  const next:Record<string,unknown>={...tokens,...updated,client_id:connection.client_id,resource:connection.resource,obtained_at:new Date().toISOString()};
  const encrypted=encryptTokens(next);
  const accessExpiry=new Date(Date.now()+Number(updated.expires_in||86400)*1000).toISOString();
  const refreshExpiry=new Date(Date.now()+Number(updated.refresh_token_expires_in||31536000)*1000).toISOString();
  const saved=await fetch(db.url+"/rest/v1/chatb2k_tiktok_mcp_social_connections?id=eq."+encodeURIComponent(connection.id)+"&user_id=eq."+encodeURIComponent(connection.user_id),{
    method:"PATCH",headers:{apikey:db.key,authorization:"Bearer "+db.key,"content-type":"application/json"},
    body:JSON.stringify({...encrypted,token_expires_at:accessExpiry,refresh_token_expires_at:refreshExpiry,last_verified_at:new Date().toISOString(),updated_at:new Date().toISOString()})
  });
  if(!saved.ok)throw new TikTokSocialError(503,"Refreshed TikTok credentials could not be persisted.");
  return next;
}
export default async function handler(req:any,res:any) {
  res.setHeader("Cache-Control","no-store");
  if(req.method!=="POST"){res.setHeader("Allow","POST");return res.status(405).json({error:"method_not_allowed"});}
  try {
    const actor=await currentUser(req),body=req.body||{},connectionId=String(body.connection_id||""),toolName=String(body.tool_name||"");
    if(!/^[0-9a-f-]{36}$/i.test(connectionId))throw new TikTokSocialError(400,"A valid TikTok Social connection ID is required.");
    const db=supabase(),headers={apikey:db.key,authorization:"Bearer "+db.key};
    const lookup=await fetch(db.url+"/rest/v1/chatb2k_tiktok_mcp_social_connections?id=eq."+encodeURIComponent(connectionId)+"&user_id=eq."+encodeURIComponent(actor.id)+"&provider=eq.social&connection_status=eq.connected&select=id,user_id,client_id,resource,token_ciphertext,token_iv,token_tag,token_expires_at,refresh_token_expires_at&limit=1",{headers});
    const rows=await lookup.json().catch(()=>[]),connection=Array.isArray(rows)?rows[0]:null;
    if(!lookup.ok||!connection)throw new TikTokSocialError(404,"Connected TikTok Social account not found for this user.");
    const meta=await oauthMetadata();
    const tokens=await refreshIfNeeded(connection,db,meta);
    const mcpHeaders={Authorization:"Bearer "+String(tokens.access_token),"Content-Type":"application/json",Accept:"application/json, text/event-stream"};
    if(!toolName) {
      const response=await fetch(SOCIAL_RESOURCE,{method:"POST",headers:mcpHeaders,body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/list",params:{}})});
      const result=await mcpJson(response);
      if(!response.ok)throw new TikTokSocialError(502,"TikTok Social tools/list request failed.");
      return res.status(200).json(result);
    }
    const listResponse=await fetch(SOCIAL_RESOURCE,{method:"POST",headers:mcpHeaders,body:JSON.stringify({jsonrpc:"2.0",id:2,method:"tools/list",params:{}})});
    const listing=await mcpJson(listResponse) as any;
    const selected=listing?.result?.tools?.find((t:any)=>t.name===toolName);
    if(!listResponse.ok||!selected)throw new TikTokSocialError(400,"Requested TikTok Social tool is not available.");
    if(selected.annotations?.readOnlyHint!==true)throw new TikTokSocialError(403,"Only read-only TikTok Social tools are enabled in this initial integration phase.");
    const call=await fetch(SOCIAL_RESOURCE,{method:"POST",headers:mcpHeaders,body:JSON.stringify({jsonrpc:"2.0",id:3,method:"tools/call",params:{name:toolName,arguments:body.arguments||{}}})});
    const result=await mcpJson(call);
    if(!call.ok)throw new TikTokSocialError(502,"TikTok Social tool call failed.");
    return res.status(200).json(result);
  } catch(e) { return fail(res,e); }
}

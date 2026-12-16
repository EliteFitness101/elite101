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
const sleep=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));

async function loadConnection(id:string,userId:string,db:any) {
  const url=new URL(db.url+"/rest/v1/chatb2k_tiktok_mcp_social_connections");
  url.searchParams.set("id","eq."+id);
  url.searchParams.set("user_id","eq."+userId);
  url.searchParams.set("provider","eq.social");
  url.searchParams.set("connection_status","eq.connected");
  url.searchParams.set("select","id,user_id,client_id,resource,token_ciphertext,token_iv,token_tag,token_expires_at,refresh_token_expires_at,refresh_lock_until");
  url.searchParams.set("limit","1");
  const response=await fetch(url,{headers:{apikey:db.key,authorization:"Bearer "+db.key}});
  const rows=await response.json().catch(()=>[]);
  if(!response.ok||!Array.isArray(rows)||!rows[0])throw new TikTokSocialError(404,"Connected TikTok Social account not found.");
  return rows[0];
}
async function refreshIfNeeded(connection:any,db:any,meta:any):Promise<Record<string,unknown>> {
  let current=connection;
  for(let attempt=0;attempt<4;attempt++) {
    const tokens=decryptTokens(current);
    if(Number(current.token_expires_at?new Date(current.token_expires_at).getTime():0)>Date.now()+5*60*1000)return tokens;
    if(Number(current.refresh_token_expires_at?new Date(current.refresh_token_expires_at).getTime():0)<Date.now())
      throw new TikTokSocialError(401,"TikTok authorization expired; reconnect this account.");
    const now=new Date().toISOString(),lockUntil=new Date(Date.now()+90*1000).toISOString();
    const claimUrl=new URL(db.url+"/rest/v1/chatb2k_tiktok_mcp_social_connections");
    claimUrl.searchParams.set("id","eq."+current.id);
    claimUrl.searchParams.set("user_id","eq."+current.user_id);
    claimUrl.searchParams.set("connection_status","eq.connected");
    claimUrl.searchParams.set("or",`(refresh_lock_until.is.null,refresh_lock_until.lt.${now})`);
    const claim=await fetch(claimUrl,{method:"PATCH",headers:{apikey:db.key,authorization:"Bearer "+db.key,"content-type":"application/json",Prefer:"return=representation"},body:JSON.stringify({refresh_lock_until:lockUntil})});
    const claimed=await claim.json().catch(()=>[]);
    if(!claim.ok)throw new TikTokSocialError(503,"TikTok token refresh lock could not be acquired.");
    if(!Array.isArray(claimed)||claimed.length!==1) {
      await sleep(1200);
      current=await loadConnection(current.id,current.user_id,db);
      continue;
    }
    try {
      const form=new URLSearchParams({grant_type:"refresh_token",refresh_token:String(tokens.refresh_token),client_id:String(current.client_id)});
      const response=await fetch(meta.token_endpoint,{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:form});
      const updated=await mcpJson(response) as Record<string,unknown>;
      if(!response.ok||typeof updated.access_token!=="string"||typeof updated.refresh_token!=="string") {
        const invalidGrant=response.status===400||response.status===401;
        await fetch(db.url+"/rest/v1/chatb2k_tiktok_mcp_social_connections?id=eq."+encodeURIComponent(current.id)+"&user_id=eq."+encodeURIComponent(current.user_id)+"&refresh_lock_until=eq."+encodeURIComponent(lockUntil),{
          method:"PATCH",headers:{apikey:db.key,authorization:"Bearer "+db.key,"content-type":"application/json"},
          body:JSON.stringify({refresh_lock_until:null,...(invalidGrant?{connection_status:"reauthorization_required"}:{}),updated_at:new Date().toISOString()})
        });
        throw new TikTokSocialError(invalidGrant?401:502,invalidGrant?"TikTok authorization expired; reconnect this account.":"TikTok token refresh failed; retry after checking provider availability.");
      }
      const next:Record<string,unknown>={...tokens,...updated,client_id:current.client_id,resource:current.resource,obtained_at:new Date().toISOString()};
      const encrypted=encryptTokens(next);
      const accessExpiry=new Date(Date.now()+Number(updated.expires_in||86400)*1000).toISOString();
      const refreshExpiry=new Date(Date.now()+Number(updated.refresh_token_expires_in||31536000)*1000).toISOString();
      const saved=await fetch(db.url+"/rest/v1/chatb2k_tiktok_mcp_social_connections?id=eq."+encodeURIComponent(current.id)+"&user_id=eq."+encodeURIComponent(current.user_id)+"&refresh_lock_until=eq."+encodeURIComponent(lockUntil),{
        method:"PATCH",headers:{apikey:db.key,authorization:"Bearer "+db.key,"content-type":"application/json",Prefer:"return=representation"},
        body:JSON.stringify({...encrypted,token_expires_at:accessExpiry,refresh_token_expires_at:refreshExpiry,refresh_lock_until:null,last_verified_at:new Date().toISOString(),updated_at:new Date().toISOString()})
      });
      const savedRows=await saved.json().catch(()=>[]);
      if(!saved.ok||!Array.isArray(savedRows)||savedRows.length!==1)
        throw new TikTokSocialError(503,"Refreshed TikTok credentials could not be persisted; reconnect only if the account reports expired.");
      return next;
    } catch(error) {
      await fetch(db.url+"/rest/v1/chatb2k_tiktok_mcp_social_connections?id=eq."+encodeURIComponent(current.id)+"&user_id=eq."+encodeURIComponent(current.user_id)+"&refresh_lock_until=eq."+encodeURIComponent(lockUntil),{
        method:"PATCH",headers:{apikey:db.key,authorization:"Bearer "+db.key,"content-type":"application/json"},
        body:JSON.stringify({refresh_lock_until:null,updated_at:new Date().toISOString()})
      }).catch(()=>undefined);
      throw error;
    }
  }
  throw new TikTokSocialError(409,"TikTok token refresh is already in progress. Retry shortly.");
}

export default async function handler(req:any,res:any) {
  res.setHeader("Cache-Control","no-store");
  if(req.method!=="POST"){res.setHeader("Allow","POST");return res.status(405).json({error:"method_not_allowed"});}
  try {
    const actor=await currentUser(req),body=req.body||{},connectionId=String(body.connection_id||""),toolName=String(body.tool_name||"");
    if(!/^[0-9a-f-]{36}$/i.test(connectionId))throw new TikTokSocialError(400,"A valid TikTok Social connection ID is required.");
    const db=supabase(),headers={apikey:db.key,authorization:"Bearer "+db.key};
    const lookup=await fetch(db.url+"/rest/v1/chatb2k_tiktok_mcp_social_connections?id=eq."+encodeURIComponent(connectionId)+"&user_id=eq."+encodeURIComponent(actor.id)+"&provider=eq.social&connection_status=eq.connected&select=id,user_id,client_id,resource,token_ciphertext,token_iv,token_tag,token_expires_at,refresh_token_expires_at,refresh_lock_until&limit=1",{headers});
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

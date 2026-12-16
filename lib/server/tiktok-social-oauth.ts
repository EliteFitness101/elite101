import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const SOCIAL_SERVER = "tt-ads-mcp-organic-social";
export const SOCIAL_RESOURCE = "https://business-api.tiktok.com/open_mcp/tt-ads-mcp-organic-social";
const BASE = "https://business-api.tiktok.com/open_mcp/" + SOCIAL_SERVER;

export class TikTokSocialError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
function env(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new TikTokSocialError(503, "TikTok Social MCP is not fully configured.");
  return value;
}
export function redirectUri() {
  const value = process.env.TIKTOK_SOCIAL_REDIRECT_URI || "https://elite.resofit.fit/api/auth/tiktok-social/callback";
  const u = new URL(value);
  if (u.protocol !== "https:" || u.hostname !== "elite.resofit.fit" || u.pathname !== "/api/auth/tiktok-social/callback" || u.search || u.hash)
    throw new TikTokSocialError(503, "TikTok Social redirect URI does not match the registered production callback.");
  return u.toString();
}
export function supabase() {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "").replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  const anon = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || "";
  if (!url || !key || !anon) throw new TikTokSocialError(503, "TikTok Social backend configuration is incomplete.");
  return { url, key, anon };
}
export async function currentUser(req: any) {
  const match = String(req.headers?.authorization || "").match(/^Bearer\s+(.+)$/i);
  if (!match) throw new TikTokSocialError(401, "Sign in before connecting TikTok.");
  const {url,anon}=supabase();
  const r=await fetch(url+"/auth/v1/user",{headers:{apikey:anon,authorization:"Bearer "+match[1]}});
  if(!r.ok) throw new TikTokSocialError(401,"The current Elite session could not be verified.");
  const u=await r.json() as {id?:string};
  if(!u.id) throw new TikTokSocialError(401,"A verified Elite user is required.");
  return u.id;
}
export function stateCookie(state: string, verifier: string, userId: string) {
  const secret=env("TIKTOK_SOCIAL_STATE_SECRET");
  if(secret.length<32) throw new TikTokSocialError(503,"TikTok Social state secret must contain at least 32 characters.");
  const payload=Buffer.from(JSON.stringify({state,verifier,userId,iat:Date.now()})).toString("base64url");
  const sig=createHmac("sha256",secret).update(payload).digest("base64url");
  return payload+"."+sig;
}
export function readStateCookie(value?: string) {
  if(!value) return null;
  const parts=value.split(".");
  if(parts.length!==2) return null;
  const secret=process.env.TIKTOK_SOCIAL_STATE_SECRET||"";
  if(secret.length<32) return null;
  const expected=createHmac("sha256",secret).update(parts[0]).digest();
  const supplied=Buffer.from(parts[1],"base64url");
  if(supplied.length!==expected.length||!timingSafeEqual(supplied,expected)) return null;
  try {
    const p=JSON.parse(Buffer.from(parts[0],"base64url").toString("utf8"));
    if(typeof p.state!=="string"||typeof p.verifier!=="string"||typeof p.userId!=="string"||Date.now()-p.iat>10*60*1000||p.iat>Date.now()+30000) return null;
    return p as {state:string;verifier:string;userId:string;iat:number};
  } catch { return null; }
}
export function clearCookie(res:any) {
  res.setHeader("Set-Cookie","tiktok_social_oauth=; Path=/api/auth/tiktok-social; HttpOnly; Secure; SameSite=Lax; Max-Age=0");
}
export async function oauthMetadata() {
  const r=await fetch(BASE+"/oauth/.well-known/openid-configuration",{headers:{accept:"application/json"}});
  if(!r.ok) throw new TikTokSocialError(502,"TikTok OAuth metadata discovery failed.");
  return await r.json() as {authorization_endpoint:string;registration_endpoint:string;token_endpoint:string};
}
export async function getClient(meta: Awaited<ReturnType<typeof oauthMetadata>>) {
  const {url,key}=supabase(), uri=redirectUri();
  const existing=await fetch(url+"/rest/v1/elite_tiktok_social_oauth_clients?singleton=eq.true&select=client_id,redirect_uri&limit=1",{headers:{apikey:key,authorization:"Bearer "+key}});
  if(!existing.ok) throw new TikTokSocialError(503,"TikTok Social client registry is unavailable; apply its database migration first.");
  const rows=await existing.json() as Array<{client_id:string;redirect_uri:string}>;
  if(rows[0]) {
    if(rows[0].redirect_uri!==uri) throw new TikTokSocialError(409,"Registered TikTok Social redirect URI differs from production configuration.");
    return rows[0].client_id;
  }
  const reg=await fetch(meta.registration_endpoint,{method:"POST",headers:{"content-type":"application/json",accept:"application/json"},body:JSON.stringify({client_name:"Elite NG",redirect_uris:[uri],token_endpoint_auth_method:"none",grant_types:["authorization_code","refresh_token"],response_types:["code"]})});
  const body=await reg.json().catch(()=>({})) as {client_id?:string};
  if(!reg.ok||!body.client_id) throw new TikTokSocialError(502,"TikTok Social Dynamic Client Registration failed.");
  const saved=await fetch(url+"/rest/v1/elite_tiktok_social_oauth_clients",{method:"POST",headers:{apikey:key,authorization:"Bearer "+key,"content-type":"application/json",Prefer:"resolution=ignore-duplicates,return=minimal"},body:JSON.stringify({singleton:true,client_id:body.client_id,redirect_uri:uri})});
  if(!saved.ok) throw new TikTokSocialError(503,"TikTok Social client ID could not be persisted.");
  return body.client_id;
}
export function encryptTokens(tokens:Record<string,unknown>) {
  const raw=env("TIKTOK_SOCIAL_TOKEN_ENCRYPTION_KEY");
  const key=/^[a-f0-9]{64}$/i.test(raw)?Buffer.from(raw,"hex"):Buffer.from(raw,"base64");
  if(key.length!==32) throw new TikTokSocialError(503,"TikTok Social encryption key must decode to 32 bytes.");
  const iv=randomBytes(12), cipher=createCipheriv("aes-256-gcm",key,iv);
  const encrypted=Buffer.concat([cipher.update(JSON.stringify(tokens),"utf8"),cipher.final()]);
  return {token_ciphertext:encrypted.toString("base64"),token_iv:iv.toString("base64"),token_tag:cipher.getAuthTag().toString("base64")};
}
export function decryptTokens(row:{token_ciphertext:string;token_iv:string;token_tag:string}) {
  const raw=env("TIKTOK_SOCIAL_TOKEN_ENCRYPTION_KEY");
  const key=/^[a-f0-9]{64}$/i.test(raw)?Buffer.from(raw,"hex"):Buffer.from(raw,"base64");
  if(key.length!==32) throw new TikTokSocialError(503,"TikTok Social encryption key is invalid.");
  try {
    const d=createDecipheriv("aes-256-gcm",key,Buffer.from(row.token_iv,"base64"));
    d.setAuthTag(Buffer.from(row.token_tag,"base64"));
    return JSON.parse(Buffer.concat([d.update(Buffer.from(row.token_ciphertext,"base64")),d.final()]).toString("utf8")) as Record<string,unknown>;
  } catch { throw new TikTokSocialError(503,"Stored TikTok Social credentials could not be decrypted."); }
}
export async function exchangeCode(meta:Awaited<ReturnType<typeof oauthMetadata>>,clientId:string,code:string,verifier:string) {
  const form=new URLSearchParams({grant_type:"authorization_code",code,code_verifier:verifier,redirect_uri:redirectUri(),client_id:clientId});
  const r=await fetch(meta.token_endpoint,{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:form});
  const data=await r.json().catch(()=>({})) as Record<string,unknown>;
  if(!r.ok||typeof data.access_token!=="string"||typeof data.refresh_token!=="string") throw new TikTokSocialError(502,"TikTok authorization-code exchange failed.");
  return data;
}
export async function fail(res:any,error:unknown) {
  const status=error instanceof TikTokSocialError?error.status:500;
  const message=error instanceof Error?error.message:"TikTok Social request failed.";
  return res.status(status).json({error:message});
}

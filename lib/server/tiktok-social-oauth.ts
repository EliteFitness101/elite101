import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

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
  const u=await r.json() as {id?:string;email?:string};
  if(!u.id||!u.email) throw new TikTokSocialError(401,"A verified Elite user identity is required.");
  return {id:u.id,email:u.email};
}
export async function oauthMetadata() {
  const r=await fetch(BASE+"/oauth/.well-known/openid-configuration",{headers:{accept:"application/json"}});
  if(!r.ok) throw new TikTokSocialError(502,"TikTok OAuth metadata discovery failed.");
  const meta=await r.json() as {authorization_endpoint:string;registration_endpoint:string;token_endpoint:string};
  if(!meta.authorization_endpoint||!meta.registration_endpoint||!meta.token_endpoint)
    throw new TikTokSocialError(502,"TikTok OAuth metadata is incomplete.");
  return meta;
}
export async function registerClient(meta: Awaited<ReturnType<typeof oauthMetadata>>, uri: string) {
  const response=await fetch(meta.registration_endpoint,{method:"POST",headers:{"content-type":"application/json",accept:"application/json"},body:JSON.stringify({
    client_name:"Elite NG",redirect_uris:[uri],token_endpoint_auth_method:"none",
    grant_types:["authorization_code","refresh_token"],response_types:["code"]
  })});
  const data=await response.json().catch(()=>({})) as {client_id?:string};
  if(!response.ok||!data.client_id) throw new TikTokSocialError(502,"TikTok Social Dynamic Client Registration failed.");
  return data.client_id;
}
export function encryptTokens(tokens:Record<string,unknown>) {
  const raw=env("TIKTOK_SOCIAL_TOKEN_ENCRYPTION_KEY");
  const key=/^[a-f0-9]{64}$/i.test(raw)?Buffer.from(raw,"hex"):Buffer.from(raw,"base64");
  if(key.length!==32) throw new TikTokSocialError(503,"TikTok Social encryption key must decode to 32 bytes.");
  const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",key,iv);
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
export async function exchangeCode(meta:Awaited<ReturnType<typeof oauthMetadata>>,clientId:string,code:string,verifier:string,uri:string) {
  const form=new URLSearchParams({grant_type:"authorization_code",code,code_verifier:verifier,redirect_uri:uri,client_id:clientId});
  const r=await fetch(meta.token_endpoint,{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:form});
  const data=await r.json().catch(()=>({})) as Record<string,unknown>;
  if(!r.ok||typeof data.access_token!=="string"||typeof data.refresh_token!=="string")
    throw new TikTokSocialError(502,"TikTok authorization-code exchange failed.");
  return data;
}
export function stateHash(state:string) { return createHash("sha256").update(state).digest("hex"); }
export async function fail(res:any,error:unknown) {
  const status=error instanceof TikTokSocialError?error.status:500;
  const message=error instanceof Error?error.message:"TikTok Social request failed.";
  return res.status(status).json({error:message});
}

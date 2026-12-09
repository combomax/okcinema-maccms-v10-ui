const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { URL } = require('node:url');

const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');
const DATA = process.env.DATA_DIR || path.join(ROOT, 'data');
const SETTINGS_FILE = path.join(DATA, 'settings.json');
const IMPORTED_CATALOG_FILE = path.join(DATA, 'imported-catalog.json');
const SEARCH_HOT_FILE = path.join(DATA, 'search-hot.json');
const USERS_FILE = path.join(DATA, 'users.json');
const TOKEN_KEY_FILE = path.join(DATA, '.token-key');
const THEME_CONFIG_FILE = process.env.THEME_CONFIG_FILE || path.join(ROOT, 'maccms-theme', 'config', 'theme_config.json');
const PORT = Number(process.env.PORT || 4173);
const catalog = require('./src/catalog');
const { parseMacPlayback } = require('./src/playback');
const { SourceSync } = require('./src/sync-sources');
const mediaSync = new SourceSync({ dataDir: DATA, catalogFallback: catalog.items });
const mime = { '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.json':'application/json; charset=utf-8', '.svg':'image/svg+xml', '.png':'image/png', '.jpg':'image/jpeg' };

function readSettings() {
  try { return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); }
  catch { return { brand: '时空影院', maccmsBaseUrl: process.env.MACCMS_BASE_URL || 'http://127.0.0.1', apiPath: process.env.MACCMS_API_PATH || '/api.php', playerSources: [] }; }
}
function getCatalogItems() {
  try { const parsed=JSON.parse(fs.readFileSync(IMPORTED_CATALOG_FILE,'utf8')); if(Array.isArray(parsed)&&parsed.length) return parsed; } catch {}
  return catalog.items;
}
function macApiEndpoint(settings){const origin=new URL(settings.maccmsBaseUrl);if(!['http:','https:'].includes(origin.protocol))throw Error('MacCMS URL must use HTTP or HTTPS');const api=new URL(settings.apiPath||'/api.php',origin);api.pathname=api.pathname.replace(/\/$/,'')+'/provide/vod/';return api}
function macTypeSlug(name){const value=String(name||'');if(/电影/.test(value))return'movie';if(/剧|连续/.test(value))return'tv';if(/综艺|真人/.test(value))return'variety';if(/动漫|动画/.test(value))return'anime';if(/短剧/.test(value))return'short';if(/纪录/.test(value))return'documentary';return'movie'}
function normalizeMacVod(row,baseUrl){const pinyin=String(row.vod_en||'').toLowerCase(),playFrom=String(row.vod_play_from||''),playUrl=String(row.vod_play_url||'');const from=playFrom.includes('$$$')?playFrom:(playFrom.includes(',')&&playUrl.includes('$$$')?playFrom.split(',').join('$$$'):playFrom);let poster=String(row.vod_pic||'');try{if(poster&&!/^https?:/i.test(poster))poster=new URL(poster,baseUrl).href}catch{}return{id:String(row.vod_id),vod_id:Number(row.vod_id),type:macTypeSlug(row.type_name),type_id:Number(row.type_id)||0,title:String(row.vod_name||''),subtitle:String(row.vod_sub||''),pinyin,initials:String(row.vod_letter||pinyin||'').toUpperCase().slice(0,1),posterUrl:poster,area:String(row.vod_area||''),year:String(row.vod_year||''),score:String(row.vod_score||'0'),doubanScore:String(row.vod_douban_score||''),popularity:Number(row.vod_hits||0),tags:String(row.vod_class||'').split(/[,，]/).filter(Boolean),genre:String(row.vod_class||''),status:String(row.vod_remarks||''),synopsis:String(row.vod_content||''),actor:String(row.vod_actor||''),director:String(row.vod_director||''),language:String(row.vod_lang||''),vod_play_from:from,vod_play_url:playUrl}}
async function requestMacCMS(settings,params){const endpoint=macApiEndpoint(settings);for(const[key,value]of Object.entries(params))if(value!==undefined&&value!==''&&value!=='all')endpoint.searchParams.set(key,String(value));const response=await fetch(endpoint,{headers:{accept:'application/json'},signal:AbortSignal.timeout(10000)});if(!response.ok)throw Error(`MacCMS API returned HTTP ${response.status}`);const data=await response.json();if(Number(data.code)>1)throw Error(data.msg||'MacCMS API rejected the request');return data}
async function fetchMacCMS(settings,params={}){if(params.ids){const details=await requestMacCMS(settings,{ac:'videolist',ids:params.ids,pagesize:params.pagesize||1});return{items:Array.isArray(details.list)?details.list.map(row=>normalizeMacVod(row,settings.maccmsBaseUrl)):[],types:[],page:Number(details.page)||1,pagecount:Number(details.pagecount)||1,total:Number(details.total)||0}}const list=await requestMacCMS(settings,{ac:'list',pagesize:100,pg:1,...params});const summaries=Array.isArray(list.list)?list.list:[];const ids=summaries.map(row=>row.vod_id).filter(Boolean).join(',');let details={list:[]};if(ids)details=await requestMacCMS(settings,{ac:'videolist',ids,pagesize:summaries.length});const detailById=new Map((details.list||[]).map(row=>[String(row.vod_id),row]));const items=summaries.map(row=>normalizeMacVod({...row,...(detailById.get(String(row.vod_id))||{})},settings.maccmsBaseUrl));return{items,types:Array.isArray(list.class)?list.class.map(x=>({id:String(x.type_id||x.id),label:x.type_name||x.name||'',icon:'▣'})):[],page:Number(list.page)||1,pagecount:Number(list.pagecount)||1,total:Number(list.total)||0}}
function readSearchHot(){try{return JSON.parse(fs.readFileSync(SEARCH_HOT_FILE,'utf8'))}catch{return {}}}
function readUsers(){try{return JSON.parse(fs.readFileSync(USERS_FILE,'utf8'))}catch{return {nextId:1,users:[]}}}
function writeUsers(value){fs.mkdirSync(DATA,{recursive:true});fs.writeFileSync(USERS_FILE,JSON.stringify(value,null,2))}
function tokenKey(){if(process.env.JWT_SECRET)return process.env.JWT_SECRET;try{return fs.readFileSync(TOKEN_KEY_FILE)}catch{fs.mkdirSync(DATA,{recursive:true});const key=crypto.randomBytes(48);fs.writeFileSync(TOKEN_KEY_FILE,key);return key}}
function signToken(uid){const payload=Buffer.from(JSON.stringify({uid,exp:Math.floor(Date.now()/1000)+604800})).toString('base64url');const sig=crypto.createHmac('sha256',tokenKey()).update(payload).digest('base64url');return `${payload}.${sig}`}
function tokenUser(req){const token=String(req.headers.authorization||'').replace(/^Bearer\s+/i,'');const [payload,sig]=token.split('.');if(!payload||!sig)return null;const expect=crypto.createHmac('sha256',tokenKey()).update(payload).digest();let got;try{got=Buffer.from(sig,'base64url')}catch{return null}if(got.length!==expect.length||!crypto.timingSafeEqual(got,expect))return null;try{const data=JSON.parse(Buffer.from(payload,'base64url').toString());return data.exp>Date.now()/1000?Number(data.uid):null}catch{return null}}
function signedOn(user,date){return(user.signins||[]).some(row=>row.date===date)}
function siteDate(date=new Date()){const parts=new Intl.DateTimeFormat('en-CA',{timeZone:process.env.SITE_TIMEZONE||'Asia/Phnom_Penh',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);const values=Object.fromEntries(parts.map(p=>[p.type,p.value]));return `${values.year}-${values.month}-${values.day}`}
function readThemeConfig() {
  try { return JSON.parse(fs.readFileSync(THEME_CONFIG_FILE, 'utf8')); }
  catch { return { ads:{ enabled:false }, carouselPinned:['1','2','3'], announcement:{ enabled:false, text:'' }, defaultQuality:'1080p', playerPriority:[] }; }
}
function send(res, status, body, type='application/json; charset=utf-8') {
  res.writeHead(status, { 'content-type': type, 'x-content-type-options':'nosniff', 'cache-control':'no-store' }); res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
}
function parseBody(req) { return new Promise((resolve, reject) => { let raw=''; req.on('data', c => { raw += c; if (raw.length > 64_000) reject(new Error('payload too large')); }); req.on('end', () => { try { resolve(JSON.parse(raw || '{}')); } catch { reject(new Error('invalid JSON')); } }); req.on('error', reject); }); }
function safeSource(url) { try { const u = new URL(url); return ['http:', 'https:'].includes(u.protocol) && !['javascript:', 'data:'].includes(u.protocol); } catch { return false; } }
const typeIds={movie:1,tv:2,variety:3,anime:4,short:5,documentary:6};
function toMacVod(item, override={}) {
  if(item.vod_id!==undefined&&item.vod_name!==undefined)return{vod_id:Number(item.vod_id),type_id:Number(item.type_id)||0,vod_name:item.vod_name,vod_sub:item.vod_sub||'',vod_en:item.vod_en||item.pinyin||'',vod_letter:String(item.vod_letter||item.initials||item.vod_en||'').toUpperCase().slice(0,1),vod_pic:item.vod_pic||item.posterUrl||'',vod_area:item.vod_area||item.area||'',vod_year:String(item.vod_year||item.year||''),vod_class:item.vod_class||item.tags?.join(',')||'',vod_douban_score:String(item.vod_douban_score??item.doubanScore??''),vod_score:String(item.vod_score??item.score??'0'),vod_play_from:override.vod_play_from??item.vod_play_from??'',vod_play_url:override.vod_play_url??item.vod_play_url??'',vod_content:item.vod_content||item.synopsis||'',vod_remarks:item.vod_remarks||item.status||'',vod_hits:Number(item.vod_hits||item.popularity||0),vod_actor:item.vod_actor||item.actor||'',vod_director:item.vod_director||item.director||'',vod_lang:item.vod_lang||item.language||''};
  return {
    vod_id:Number(String(item.id).replace(/\D/g,''))||0,
    type_id:typeIds[item.type]||0,
    vod_name:item.title,
    vod_sub:item.subtitle||'',
    vod_en:item.pinyin||'',
    vod_letter:String(item.initials||item.pinyin||'').toUpperCase().slice(0,1),
    vod_pic:item.posterUrl||'',
    vod_area:item.area||'',
    vod_year:String(item.year||''),
    vod_class:(item.tags||[]).join(','),
    vod_douban_score:String(item.doubanScore||''),
    vod_score:String(item.score||'0'),
    vod_play_from:override.vod_play_from??item.vod_play_from??'',
    vod_play_url:override.vod_play_url??item.vod_play_url??'',
    vod_content:item.synopsis||'',
    vod_remarks:item.status||'',
    vod_hits:Number(item.popularity||0),
    vod_actor:item.actor||'',
    vod_director:item.director||'',
    vod_lang:item.language||''
  };
}

async function handle(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (url.pathname.startsWith('/api/')) {
    if (req.method === 'GET' && url.pathname === '/api/health') return send(res, 200, { ok:true, service:'okcinema-demo', time:new Date().toISOString() });
    if (req.method === 'GET' && url.pathname === '/api/media-sources') return send(res,200,{items:mediaSync.listSources()});
    if (url.pathname === '/api/media-sources' && req.method === 'POST') {
      try { const body=await parseBody(req),source=mediaSync.saveSource(body);return send(res,201,{ok:true,source}); }
      catch(error) { return send(res,400,{error:'media_source_invalid',message:error.message}); }
    }
    const mediaSourceRoute=url.pathname.match(/^\/api\/media-sources\/([^/]+)(?:\/(test|sync))?$/);
    if (mediaSourceRoute) {
      const id=decodeURIComponent(mediaSourceRoute[1]),action=mediaSourceRoute[2]||'';
      if(req.method==='PUT'&&!action){try{const body=await parseBody(req),source=mediaSync.saveSource(body,id);return send(res,200,{ok:true,source})}catch(error){return send(res,400,{error:'media_source_invalid',message:error.message})}}
      if(req.method==='DELETE'&&!action){const deleted=mediaSync.deleteSource(id);return send(res,deleted?200:404,deleted?{ok:true}:{ok:false,error:'not_found'})}
      if(req.method==='POST'&&action==='test'){try{return send(res,200,await mediaSync.testSource(id))}catch(error){return send(res,502,{error:'media_source_test_failed',message:error.message})}}
      if(req.method==='POST'&&action==='sync'){try{const body=await parseBody(req),job=mediaSync.startSync(id,body.mode||'today');return send(res,202,{job})}catch(error){return send(res,400,{error:'media_source_sync_failed',message:error.message})}}
    }
    const syncJobRoute=url.pathname.match(/^\/api\/media-sync\/jobs\/([^/]+)$/);
    if(req.method==='GET'&&syncJobRoute){const job=mediaSync.getJob(decodeURIComponent(syncJobRoute[1]));return job?send(res,200,{job}):send(res,404,{error:'job_not_found'})}
    if (req.method === 'GET' && url.pathname === '/api/search/hot') {const hot=readSearchHot();return send(res,200,{items:Object.entries(hot).sort((a,b)=>b[1].count-a[1].count).slice(0,10).map(([keyword,value])=>({keyword,count:value.count}))})}
    if (req.method === 'POST' && url.pathname === '/api/search/hit') {try{const body=await parseBody(req),keyword=String(body.q||'').trim().slice(0,80);if(!keyword)return send(res,400,{error:'keyword_required'});const hot=readSearchHot(),key=keyword.toLowerCase(),old=hot[key]||{keyword,count:0};hot[key]={keyword:old.keyword,count:old.count+1,updated_at:new Date().toISOString()};fs.mkdirSync(DATA,{recursive:true});fs.writeFileSync(SEARCH_HOT_FILE,JSON.stringify(hot,null,2));return send(res,200,{ok:true})}catch(e){return send(res,400,{error:'invalid_request',message:e.message})}}
    if (req.method === 'POST' && url.pathname === '/api/user/reg') {try{const body=await parseBody(req),username=String(body.username||'').trim().slice(0,32),password=String(body.password||'');if(!/^[\w\u4e00-\u9fff-]{3,32}$/.test(username)||password.length<8)return send(res,400,{error:'invalid_credentials',message:'账号需为 3–32 位，密码至少 8 位。'});const db=readUsers();if(db.users.some(u=>u.username.toLowerCase()===username.toLowerCase()))return send(res,409,{error:'username_exists'});const salt=crypto.randomBytes(16).toString('hex'),hash=crypto.scryptSync(password,salt,64).toString('hex'),user={id:db.nextId++,username,salt,hash,history:[],favorites:[],signins:[],points:0};db.users.push(user);writeUsers(db);return send(res,201,{ok:true,token:signToken(user.id),user:{id:user.id,username:user.username}})}catch(e){return send(res,400,{error:'invalid_request',message:e.message})}}
    if (req.method === 'POST' && url.pathname === '/api/user/login') {try{const body=await parseBody(req),username=String(body.username||''),password=String(body.password||''),db=readUsers(),user=db.users.find(u=>u.username.toLowerCase()===username.toLowerCase());if(!user)return send(res,401,{error:'login_failed'});const hash=crypto.scryptSync(password,user.salt,64);if(!crypto.timingSafeEqual(hash,Buffer.from(user.hash,'hex')))return send(res,401,{error:'login_failed'});return send(res,200,{ok:true,token:signToken(user.id),user:{id:user.id,username:user.username}})}catch(e){return send(res,400,{error:'invalid_request',message:e.message})}}
    if (url.pathname.startsWith('/api/user/')) {const uid=tokenUser(req);if(!uid)return send(res,401,{error:'login_required'});const db=readUsers(),user=db.users.find(u=>u.id===uid);if(!user)return send(res,401,{error:'login_required'});
      if(req.method==='GET'&&url.pathname==='/api/user/index')return send(res,200,{user:{id:user.id,username:user.username},favorites:user.favorites||[],history:user.history||[],points:user.points||0});
      if(req.method==='GET'&&url.pathname==='/api/user/history')return send(res,200,{items:user.history||[],favorites:user.favorites||[]});
      if(req.method==='POST'&&url.pathname==='/api/user/sync'){try{const body=await parseBody(req),incoming=Array.isArray(body.history)?body.history.slice(0,100):[],merged=new Map((user.history||[]).map(x=>[`${x.vod_id}:${x.nid}`,x]));for(const row of incoming){const vod_id=Number(row.vod_id||row.id),nid=Math.max(1,Number(row.nid||1)),progress_sec=Math.max(0,Math.floor(Number(row.progress_sec??row.progress)||0));if(!Number.isSafeInteger(vod_id)||vod_id<=0)continue;const key=`${vod_id}:${nid}`,old=merged.get(key)||{};merged.set(key,{...old,vod_id,nid,progress_sec,title:String(row.title||old.title||'').slice(0,120),episode:String(row.episode||'').slice(0,80),updated_at:row.updated_at||new Date().toISOString()})}user.history=[...merged.values()].sort((a,b)=>String(b.updated_at).localeCompare(String(a.updated_at))).slice(0,100);user.favorites=[...new Set([...(user.favorites||[]),...(Array.isArray(body.favorites)?body.favorites:[]).map(Number).filter(x=>Number.isSafeInteger(x)&&x>0)])].slice(0,500);writeUsers(db);return send(res,200,{ok:true,history_count:user.history.length,favorite_count:user.favorites.length})}catch(e){return send(res,400,{error:'invalid_request',message:e.message})}}
      if(req.method==='POST'&&url.pathname==='/api/user/progress'){try{const body=await parseBody(req),vod_id=Number(body.vod_id),nid=Math.max(1,Number(body.nid||1)),progress_sec=Math.max(0,Math.floor(Number(body.progress_sec)||0));if(!Number.isSafeInteger(vod_id)||vod_id<=0)return send(res,400,{error:'invalid_vod_id'});user.history=user.history||[];const row=user.history.find(x=>x.vod_id===vod_id&&x.nid===nid),record={vod_id,nid,progress_sec,title:String(body.title||row?.title||'').slice(0,120),episode:String(body.episode||'').slice(0,80),updated_at:new Date().toISOString()};if(row)Object.assign(row,record);else user.history.unshift(record);user.history=user.history.slice(0,100);writeUsers(db);return send(res,200,{ok:true})}catch(e){return send(res,400,{error:'invalid_request',message:e.message})}}
      if(req.method==='POST'&&url.pathname==='/api/user/favorite'){try{const body=await parseBody(req),vod_id=Number(body.vod_id);if(!Number.isSafeInteger(vod_id)||vod_id<=0)return send(res,400,{error:'invalid_vod_id'});const favorites=new Set(user.favorites||[]);if(body.active===true)favorites.add(vod_id);else favorites.delete(vod_id);user.favorites=[...favorites].slice(0,500);writeUsers(db);return send(res,200,{ok:true,favorites:user.favorites})}catch(e){return send(res,400,{error:'invalid_request',message:e.message})}}
      if(url.pathname==='/api/user/signin'&&req.method==='GET'){const month=siteDate().slice(0,7),today=siteDate(),dates=(user.signins||[]).filter(x=>x.date.startsWith(month)).map(x=>x.date.slice(8,10));return send(res,200,{today:signedOn(user,today),dates,streak:user.signin_streak||0,points:user.points||0})}
      if(url.pathname==='/api/user/signin'&&req.method==='POST'){const today=siteDate();user.signins=user.signins||[];if(user.signins.some(x=>x.date===today))return send(res,200,{ok:true,already:true,dates:user.signins.filter(x=>x.date.startsWith(today.slice(0,7))).map(x=>x.date.slice(8,10)),streak:user.signin_streak||1,points:user.points||0});const yesterday=siteDate(new Date(Date.now()-86400000));user.signin_streak=signedOn(user,yesterday)?(user.signin_streak||0)+1:1;user.points=(user.points||0)+5;user.signins.push({date:today,points:5});writeUsers(db);return send(res,200,{ok:true,dates:user.signins.filter(x=>x.date.startsWith(today.slice(0,7))).map(x=>x.date.slice(8,10)),streak:user.signin_streak,points:user.points})}
      return send(res,404,{error:'not_found'});
    }
    if (req.method === 'GET' && url.pathname === '/api/catalog') {
      const q = (url.searchParams.get('q') || '').trim().toLowerCase().replace(/\s+/g,'');
      const type = url.searchParams.get('type') || 'all';
      const area=url.searchParams.get('area')||'all', year=url.searchParams.get('year')||'all', klass=url.searchParams.get('class')||'all';
      const settings=readSettings(), all=getCatalogItems();
      if(settings.dataSource==='maccms'){
        try{
          const remote=await fetchMacCMS(settings,{...(url.searchParams.get('typeId')?{t:url.searchParams.get('typeId')}:{}),...(year!=='all'?{year}:{}),...(q&&/[\u4e00-\u9fff]/.test(q)?{wd:q}:{}),pg:url.searchParams.get('page')||1,pagesize:100});
          let rows=remote.items.filter(item=>(type==='all'||item.type===type)&&(area==='all'||item.area===area)&&(year==='all'||item.year===year)&&(klass==='all'||item.tags.includes(klass))&&(!q||`${item.title} ${item.tags.join(' ')} ${item.genre} ${item.area} ${item.pinyin}`.toLowerCase().replace(/\s+/g,'').includes(q)||item.pinyin===q||item.initials.toLowerCase()===q));
          const sort=url.searchParams.get('sort')||'recent';if(sort==='score')rows.sort((a,b)=>Number(b.score)-Number(a.score));else if(sort==='popular')rows.sort((a,b)=>b.popularity-a.popularity);else rows.sort((a,b)=>String(b.year).localeCompare(String(a.year)));
          const categories=[...new Map(remote.types.map(t=>[macTypeSlug(t.label),{id:macTypeSlug(t.label),label:t.label,icon:t.icon,typeId:Number(t.id)}])).values()];
          return send(res,200,{items:rows.map(item=>toMacVod(item,settings.titleSources?.[String(item.vod_id)])),categories:categories.length?categories:catalog.categories,total:remote.total,page:remote.page,pagecount:remote.pagecount});
        }catch(error){return send(res,502,{error:'maccms_unavailable',message:`MacCMS 数据接口读取失败：${error.message}`})}
      }
      let items = all.filter(item => (type === 'all' || item.type === type) && (area==='all'||item.area===area) && (year==='all'||String(item.year)===year) && (klass==='all'||(item.tags||[]).includes(klass)) && (!q || `${item.title} ${item.tags.join(' ')} ${item.genre} ${item.area} ${item.pinyin} ${item.initials}`.toLowerCase().replace(/\s+/g,'').includes(q) || String(item.initials||'').toLowerCase()===q));
      const sort=url.searchParams.get('sort')||'recent';if(sort==='score')items=items.slice().sort((a,b)=>Number(b.score)-Number(a.score));else if(sort==='popular')items=items.slice().sort((a,b)=>Number(b.popularity||0)-Number(a.popularity||0));
      return send(res, 200, { items:items.map(item=>toMacVod(item,settings.titleSources?.[String(item.vod_id||Number(String(item.id).replace(/\D/g,''))||0)])), categories:catalog.categories });
    }
    if (req.method === 'GET' && url.pathname.startsWith('/api/title/')) {
      const id=url.pathname.split('/').pop(),s=readSettings();
      if(s.dataSource==='maccms'){try{const remote=await fetchMacCMS(s,{ac:'detail',ids:id,pagesize:1}),row=remote.items[0];if(!row)return send(res,404,{error:'title_not_found'});return send(res,200,toMacVod(row,s.titleSources?.[String(row.vod_id)]))}catch(error){return send(res,502,{error:'maccms_unavailable',message:error.message})}}
      const item=getCatalogItems().find(v=>String(v.vod_id||v.id)===id||String(Number(String(v.id).replace(/\D/g,'')))===id);
      if(!item)return send(res,404,{error:'title_not_found'});return send(res,200,toMacVod(item,s.titleSources?.[String(item.vod_id||Number(String(item.id).replace(/\D/g,''))||0)]));
    }
    if (req.method === 'GET' && url.pathname === '/api/settings') {
      const s = readSettings(); return send(res, 200, { brand:s.brand, dataSource:s.dataSource||'demo', maccmsBaseUrl:s.maccmsBaseUrl, apiPath:s.apiPath, playerSources:s.playerSources || [], titleSources:s.titleSources||{}, theme:readThemeConfig() });
    }
    if (req.method === 'GET' && url.pathname === '/api/site-config') {
      const s=readSettings(); return send(res,200,{maccms:{site_name:s.brand||'时空影院',site_logo:'',site_keywords:'海外华人,中文影视,电影,电视剧,纪录片',site_description:'为海外华人打造的中文影视发现体验',path_tpl:'/maccms-theme/',api_url:`${s.maccmsBaseUrl||''}${s.apiPath||'/api.php'}`}});
    }
    if (req.method === 'POST' && url.pathname === '/api/settings') {
      try {
        const body = await parseBody(req);
        const sources = Array.isArray(body.playerSources) ? body.playerSources.slice(0, 12) : [];
        for (const source of sources) if (!source.name || !safeSource(source.url)) return send(res, 400, { error:'source_url_invalid', message:'播放源需填写有效的 HTTP/HTTPS 授权地址。' });
        const titleSources={};
        for(const [vodId,config] of Object.entries(body.titleSources||{}).slice(0,500)){
          if(!/^\d+$/.test(vodId)||!config||typeof config!=='object')continue;
          const from=String(config.vod_play_from||'').slice(0,1000), playUrl=String(config.vod_play_url||'').slice(0,20000);
          if(from.split('$$$').length>20||playUrl.split('$$$').length>20)return send(res,400,{error:'playlist_invalid',message:'每部影片最多配置 20 条线路。'});
          const episodes=parseMacPlayback(from,playUrl).flatMap(route=>route.episodes);
          if(episodes.some(ep=>!safeSource(ep.url)))return send(res,400,{error:'playlist_url_invalid',message:'每集地址必须是有效的 HTTP/HTTPS 媒体 URL。'});
          const subtitles=Array.isArray(config.subtitles)?config.subtitles.slice(0,10).map(s=>({label:String(s.label||'字幕').slice(0,40),url:String(s.url||'').slice(0,1000),lang:String(s.lang||'zh').slice(0,12)})):[];
          if(subtitles.some(sub=>!safeSource(sub.url)))return send(res,400,{error:'subtitle_url_invalid',message:'字幕轨必须使用有效的 HTTP/HTTPS 地址。'});
          titleSources[vodId]={vod_play_from:from,vod_play_url:playUrl,default_quality:['4K','1080p','720p','auto'].includes(config.default_quality)?config.default_quality:'1080p',subtitles};
        }
        const settings = { brand:String(body.brand || '时空影院').slice(0,50), dataSource:body.dataSource==='maccms'?'maccms':'demo', maccmsBaseUrl:String(body.maccmsBaseUrl || '').slice(0,300), apiPath:String(body.apiPath || '/api.php').slice(0,100), playerSources:sources.map(s => ({ name:String(s.name).slice(0,40), url:String(s.url).slice(0,1500), format:['hls','mp4','iframe'].includes(s.format) ? s.format : 'hls' })), titleSources };
        fs.mkdirSync(DATA, { recursive:true }); fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2));
        const theme={ads:{enabled:body.theme?.adsEnabled===true,imageUrl:String(body.theme?.adImageUrl||'').slice(0,1500),href:String(body.theme?.adHref||'').slice(0,1500)},carouselPinned:String(body.theme?.carouselPinned||'1,2,3').split(',').map(x=>x.trim()).filter(Boolean).slice(0,20),announcement:{enabled:body.theme?.announcementEnabled===true,text:String(body.theme?.announcementText||'').slice(0,300)},defaultQuality:['4K','1080p','720p','auto'].includes(body.theme?.defaultQuality)?body.theme.defaultQuality:'1080p',playerPriority:sources.map(s=>String(s.name).slice(0,40))};
        fs.mkdirSync(path.dirname(THEME_CONFIG_FILE), { recursive:true }); fs.writeFileSync(THEME_CONFIG_FILE, JSON.stringify(theme, null, 2));
        return send(res, 200, { ok:true, settings, theme });
      } catch (e) { return send(res, 400, { error:'invalid_request', message:e.message }); }
    }
    return send(res, 404, { error:'not_found' });
  }
  let requested = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
  const file = path.resolve(PUBLIC, `.${requested}`);
  if (!file.startsWith(PUBLIC + path.sep) && file !== path.join(PUBLIC, 'index.html')) return send(res, 403, 'Forbidden', 'text/plain; charset=utf-8');
  fs.readFile(file, (err, data) => err ? send(res, 404, 'Not found', 'text/plain; charset=utf-8') : send(res, 200, data, mime[path.extname(file)] || 'application/octet-stream'));
}

if (require.main === module) {
  const explicitPort=Boolean(process.env.PORT);
  const syncInterval=setInterval(()=>mediaSync.syncAllEnabled('today').catch(error=>console.error(`Scheduled media sync failed: ${error.message}`)),2*60*60*1000);
  syncInterval.unref();
  const listen=(port)=>{const server=http.createServer(handle);server.once('error',error=>{if(error.code==='EADDRINUSE'&&!explicitPort){console.warn(`Port ${port} is already used; trying ${port+1}. Set PORT to choose explicitly.`);listen(port+1)}else{console.error(error.message);process.exitCode=1}});server.listen(port,'127.0.0.1',()=>console.log(`OKCinema demo running at http://127.0.0.1:${port}`))};
  listen(PORT);
}
module.exports={handle};

// Cloudflare Worker. Configure NOTION_TOKEN, NOTION_DATA_SOURCE_ID, ATLAS_ACCESS_KEY as secrets.
const ORIGIN="https://stjcom619-png.github.io";
const BOOK="썬킴의 거침없는 세계사";
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const rich=s=>[{text:{content:s}}];
const plain=p=>(p?.rich_text||p?.title||[]).map(t=>t.plain_text??t.text?.content??"").join("");
const props=p=>({id:p.id,recordId:plain(p.properties["기록 ID"]),topic:plain(p.properties["소주제"]),date:p.properties["독서일"]?.date?.start||"",text:plain(p.properties["노트"]),title:plain(p.properties["제목"]),edited:p.last_edited_time});
async function same(a,b){const enc=new TextEncoder();const [x,y]=await Promise.all([crypto.subtle.digest("SHA-256",enc.encode(a)),crypto.subtle.digest("SHA-256",enc.encode(b))]);return crypto.subtle.timingSafeEqual(x,y)}
export default {async fetch(req,env){
 const origin=req.headers.get("Origin");const headers={"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","Vary":"Origin"};
 if(origin===ORIGIN){headers["Access-Control-Allow-Origin"]=ORIGIN;headers["Access-Control-Allow-Methods"]="GET, POST, OPTIONS";headers["Access-Control-Allow-Headers"]="Authorization, Content-Type"}
 const out=(v,status=200)=>new Response(JSON.stringify(v),{status,headers});
 if(origin&&origin!==ORIGIN)return out({error:"Origin not allowed"},403);
 const path=new URL(req.url).pathname;
 if(path!=="/notes")return out({error:"Not found"},404);
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(!env.NOTION_TOKEN||!env.NOTION_DATA_SOURCE_ID||!env.ATLAS_ACCESS_KEY||env.ATLAS_ACCESS_KEY.length<32)return out({error:"서버 비밀값 설정이 필요합니다."},503);
 if(!(await same(req.headers.get("Authorization")||"","Bearer "+env.ATLAS_ACCESS_KEY)))return out({error:"접근 키가 올바르지 않습니다."},401);
 const call=async(path,method="GET",body)=>{const r=await fetch("https://api.notion.com/v1"+path,{method,headers:{"Authorization":"Bearer "+env.NOTION_TOKEN,"Notion-Version":"2025-09-03","Content-Type":"application/json"},...(body?{body:JSON.stringify(body)}:{})});if(!r.ok)throw Error("Notion 요청 실패 ("+r.status+")");return r.json()};
 const query=body=>call("/data_sources/"+env.NOTION_DATA_SOURCE_ID+"/query","POST",body);
 const filter={property:"도서",rich_text:{equals:BOOK}};
 try{
 if(req.method==="GET"){const rows=[];let cursor;do{const r=await query({filter,sorts:[{property:"독서일",direction:"descending"},{timestamp:"last_edited_time",direction:"descending"}],page_size:100,...(cursor?{start_cursor:cursor}:{})});rows.push(...r.results.map(props));cursor=r.has_more?r.next_cursor:null;}while(cursor&&rows.length<1000);return out({notes:rows,truncated:!!cursor})}
 if(req.method==="POST"){const raw=await req.text();if(raw.length>12000)return out({error:"입력이 너무 깁니다."},413);let b;try{b=JSON.parse(raw)}catch{return out({error:"잘못된 요청"},400)}
 if(!b||typeof b.topic!=="string"||!b.topic.trim()||b.topic.length>200||typeof b.text!=="string"||!b.text.trim()||b.text.length>1900||typeof b.date!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(b.date)||typeof b.recordId!=="string"||!uuid.test(b.recordId)||(b.id&&!uuid.test(b.id)))return out({error:"주제, 날짜, 노트(1900자 이하)를 확인해 주세요."},400);
 const properties={"제목":{title:rich(b.topic+" · "+b.date)},"도서":{rich_text:rich(BOOK)},"소주제":{rich_text:rich(b.topic)},"독서일":{date:{start:b.date}},"노트":{rich_text:rich(b.text)},"기록 ID":{rich_text:rich(b.recordId)}};
 let found=await query({filter:{and:[filter,{property:"기록 ID",rich_text:{equals:b.recordId}}]},page_size:2});
 let id=b.id||found.results[0]?.id;if(b.id){const existing=await call("/pages/"+b.id);if(existing.parent?.data_source_id!==env.NOTION_DATA_SOURCE_ID||plain(existing.properties["도서"])!==BOOK)return out({error:"편집할 수 없는 노트"},403);if(b.edited&&existing.last_edited_time!==b.edited)return out({error:"Notion에서 변경된 노트입니다. 새로 불러온 뒤 다시 편집해 주세요."},409)}
 const result=id?await call("/pages/"+id,"PATCH",{properties}):await call("/pages","POST",{parent:{type:"data_source_id",data_source_id:env.NOTION_DATA_SOURCE_ID},properties});
 return out({note:props(result)},id?200:201)}
 return out({error:"Method not allowed"},405);
 }catch(e){return out({error:e.message||"연결 오류"},502)}
}};
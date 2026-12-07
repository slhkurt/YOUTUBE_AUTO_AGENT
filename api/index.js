const json=(res,status,body)=>{res.statusCode=status;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control","no-store");res.end(JSON.stringify(body));};
export default async function handler(req,res){
 const path=new URL(req.url,"https://local.invalid").pathname.replace(/^\\/api\\/?/,"");
 if(req.method!=="GET")return json(res,405,{ok:false,error:"Method not allowed"});
 if(path==="health"||path==="") {const e=process.env;return json(res,200,{ok:true,service:"youtube-auto-agent",database:Boolean(e.SUPABASE_URL&&(e.SUPABASE_SERVICE_ROLE_KEY||e.SUPABASE_SECRET_KEY)),ai:Boolean(e.GEMINI_API_KEY),youtube:Boolean(e.GOOGLE_CLIENT_ID&&e.GOOGLE_CLIENT_SECRET&&e.TOKEN_ENCRYPTION_SECRET),automation:Boolean(e.AUTOMATION_SECRET),runner:"android-termux"});}
 return json(res,404,{ok:false,error:"Endpoint not found"});
}
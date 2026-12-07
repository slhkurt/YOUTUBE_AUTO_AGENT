import process from "node:process";
const base=(process.env.APP_BASE_URL||"").replace(/\\/$/,"");
const secret=process.env.AUTOMATION_SECRET;
if(!base||!secret){console.error("APP_BASE_URL ve AUTOMATION_SECRET ayarlanmalı.");process.exit(2);}
const response=await fetch(base+"/api/health");
const data=await response.json().catch(()=>({}));
console.log(JSON.stringify(data,null,2));
if(!response.ok)process.exit(1);
console.log("Sunucu erişilebilir; üretim iş akışı sonraki geliştirme aşamasında etkinleştirilecek.");
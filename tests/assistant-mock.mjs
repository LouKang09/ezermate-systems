// Preload only on a disposable test server. Simulate the provider with zero network traffic.
import assert from 'node:assert/strict';
assert.match(process.env.POS_PUBLIC_ORIGIN,/^http:\/\/localhost:\d+$/);
assert.equal(new URL(process.env.POS_DATABASE_URL).hostname,'127.0.0.1');
process.env.EZER_OPENAI_API_KEY='mock';
globalThis.fetch=async(url,opts)=>{
 assert.equal(url,'https://api.openai.com/v1/responses');
 const request=JSON.parse(opts.body);
 assert.equal(request.store,false);
 assert.equal(request.text.format.strict,true);
 assert.equal(request.input,'Create Coffee and add Caramel Latte for PHP 120 with 150 ml Milk');
 const text=JSON.stringify({issue:'',category:'Coffee',items:[{name:'Caramel Latte',price:12000,cost:null,recipe:[{name:'Milk',qty:150,unit:'ml'}]}]});
 return Response.json({usage:{input_tokens:100,output_tokens:55},output:[{type:'message',content:[{type:'output_text',text}]}]});
};

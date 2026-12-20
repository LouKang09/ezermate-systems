// Run against a fresh local test database only. The test creates two businesses.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

const origin = process.env.POS_PUBLIC_ORIGIN;
assert.match(origin || '', /^http:\/\/localhost:\d+$/);
assert.ok(process.env.POS_PLATFORM_ADMIN_KEY);
const password = randomUUID();
function session(){
  let cookie = '';
  return async (path, data, method = data ? 'POST':'GET', expected) => {
    const res = await fetch(origin+'/api/pos'+path, {
      method, headers:{cookie,origin,'Content-Type':'application/json','X-Ez-Pos':'1'},
      body:data ? JSON.stringify(data):undefined
    });
    const result = await res.json();
    if (expected) assert.equal(res.status,expected,path+' '+JSON.stringify(result));
    else assert.ok(res.ok,path+' '+JSON.stringify(result));
    if(res.headers.has('set-cookie'))cookie = res.headers.get('set-cookie').split(';')[0];
    return result;
  };
}
const platform = session();
await platform('/platform/login',{key:process.env.POS_PLATFORM_ADMIN_KEY});
assert.equal((await platform('/platform/accounts')).length,0,'Use a new local test database');
const offer = await platform('/offer');
assert.equal(offer.monthly_cents,null);
const price = {monthly:78900,details:'Example only',revision:offer.revision};
await platform('/platform/offer',price,'PATCH');
await platform('/platform/offer',price,'PATCH',409);
assert.equal(Number((await session()('/offer')).monthly_cents),78900);
await platform('/platform/offer',{monthly:null,details:'',revision:1},'PATCH');
assert.equal((await platform('/offer')).monthly_cents,null);

async function shop(name){
 const owner=session(),cashier=session(),email=name+'@example.invalid';
 await owner('/register',{email,business:name,name,password,trial:true});
 await owner('/login',{email,password});
 const account=(await platform('/platform/accounts')).find(x=>x.owner_email===email);
 assert.equal(account.requested_plan,'30-day trial');
 const workspace=account.id,remarks='Temporary test';
 await owner('/catalog',undefined,'GET',403);
 await platform('/platform/review',{workspace,remarks,decision:'APPROVED',emailReviewed:true},'PATCH');
 await owner('/catalog',undefined,'GET',403);
 await platform('/platform/subscription',{workspace,remarks,plan:'Local',amount:0,status:'TRIAL'},'PATCH');
 await owner('/branches',{name});
 await owner('/categories',{name:'Drinks'});
 const catalog=await owner('/catalog'),branch=catalog.branches[0].id;
 assert.equal(catalog.branches.length,1);
 await owner('/products',{category:catalog.categories[0].id,price:9000,cost:3000,name,sku:'SAME',track:true});
 const product=(await owner('/catalog')).products[0].id;
 const staff='cashier'+email;
 await owner('/users',{name:'Test',email:staff,password,branch,role:'CASHIER'});
 await cashier('/login',{email:staff,password});
 assert.equal((await owner('/setup'))[0].sellable,false);
 await owner('/stock',{branch,product,delta:1,threshold:2,remarks});
 assert.deepEqual(await owner('/setup'),[{id:branch,cashier:true,sellable:true}]);
 assert.equal((await cashier('/catalog')).products[0].cost_cents,null);
 return {owner,cashier,branch,product};
}
const a=await shop('alpha'), b=await shop('beta');
await a.owner('/platform/inquiries',undefined,'GET',401);
await a.owner('/platform/offer',price,'PATCH',401);
await a.cashier('/setup',undefined,'GET',403);
await a.owner('/catalog?branch='+b.branch,undefined,'GET',404);
assert.equal((await b.owner('/catalog')).products.length,1);
const order={branch:a.branch,payment:'GCASH',reference:'Local',items:[{product:a.product,qty:1}],request:randomUUID()};
await a.owner('/checkout',order,'POST',403);
await b.cashier('/checkout',order,'POST',403);
const same=await Promise.all([a.cashier('/checkout',order),a.cashier('/checkout',order)]);
assert.equal(same[0].id,same[1].id);
assert.deepEqual(same.map(x=>x.newSale).sort(),[false,true]);
assert.equal(Number((await a.cashier('/catalog')).products[0].stock),0);
assert.equal(Number((await b.cashier('/catalog')).products[0].stock),1);
await b.cashier('/receipt?id='+same[0].id,undefined,'GET',404);
await a.owner('/stock',{branch:a.branch,product:a.product,delta:1,threshold:2,remarks:'restock'});
const second=session(),secondEmail='second@example.invalid';
await a.owner('/users',{name:'Second cashier',email:secondEmail,password,branch:a.branch,role:'CASHIER'});
await second('/login',{email:secondEmail,password});
const attempts=await Promise.allSettled([a.cashier,second].map(cashier=>cashier('/checkout',{...order,request:randomUUID()})));
assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1);
assert.match(attempts.find(x=>x.status==='rejected').reason.message,/Insufficient stock/);
const range='/reports?from=2020-01-01&to=2099-12-31';
assert.equal(Number((await a.owner(range)).revenue),18000);
assert.equal(Number((await b.owner(range)).revenue),0);
assert.equal((await a.owner('/setup'))[0].sellable,false);
console.log('PASS public offer, approval, workspace separation, cashier permissions, receipt, concurrent checkout and reporting');

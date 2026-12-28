'use strict';
/* Shop Billing - offline, data sirf phone me (localStorage) */

/* ---------- Pure logic (node test me bhi chalta hai) ---------- */
function r2(n){ return Math.round((Number(n)||0)*100)/100; }
function money(n){
  n = r2(n);
  var s = Math.abs(n).toLocaleString('en-IN',{minimumFractionDigits:(n%1===0?0:2),maximumFractionDigits:2});
  return (n<0?'-':'') + '\u20B9' + s;
}
function computeBill(lines, discount){
  var subtotal=0, gstTotal=0;
  (lines||[]).forEach(function(l){
    var amt = r2((Number(l.price)||0)*(Number(l.qty)||0));
    subtotal = r2(subtotal+amt);
    gstTotal = r2(gstTotal + amt*(Number(l.gst)||0)/100);
  });
  discount = Math.min(Math.max(Number(discount)||0,0), r2(subtotal+gstTotal));
  return {subtotal:subtotal, gstTotal:gstTotal, discount:r2(discount),
          total:r2(subtotal+gstTotal-discount)};
}
function splitHalf(total){
  total=r2(total);
  var cash=Math.ceil(total/2);
  return {cash:cash, online:r2(total-cash), udhar:0};
}
function paymentForMode(mode,total){
  total=r2(total);
  if(mode==='cash')   return {cash:total,online:0,udhar:0};
  if(mode==='online') return {cash:0,online:total,udhar:0};
  if(mode==='udhar')  return {cash:0,online:0,udhar:total};
  if(mode==='half')   return splitHalf(total);
  return {cash:total,online:0,udhar:0};
}
function validatePayment(total,pay){
  var sum=r2((Number(pay.cash)||0)+(Number(pay.online)||0)+(Number(pay.udhar)||0));
  return {ok:Math.abs(sum-r2(total))<0.01, sum:sum, diff:r2(r2(total)-sum)};
}
function applyBillToStock(items,bill,dir){ /* dir -1 = becha, +1 = wapas */
  var byId={}; items.forEach(function(it){byId[it.id]=it;});
  (bill.lines||[]).forEach(function(l){
    if(l.itemId && byId[l.itemId]){
      byId[l.itemId].stock = r2((Number(byId[l.itemId].stock)||0) + dir*(Number(l.qty)||0));
    }
  });
  return items;
}
function normMobile(m){
  var d=String(m||'').replace(/\D/g,'');
  if(d.length===12 && d.indexOf('91')===0) d=d.slice(2);
  if(d.length===11 && d.charAt(0)==='0') d=d.slice(1);
  return d;
}
function custKey(name,mobile){
  mobile=normMobile(mobile);
  if(mobile) return 'm:'+mobile;
  return 'n:'+(name||'').trim().toLowerCase();
}
function udharByCustomer(db){
  var map={};
  (db.bills||[]).forEach(function(b){
    if(b.status==='cancelled') return;
    var u=Number(b.payments&&b.payments.udhar)||0;
    if(u<=0) return;
    var k=custKey(b.customer.name,b.customer.mobile);
    if(!map[k]) map[k]={key:k,name:b.customer.name||'',mobile:b.customer.mobile||'',pending:0,bills:[],payments:[]};
    map[k].pending=r2(map[k].pending+u); map[k].bills.push(b);
    if(b.customer.name) map[k].name=b.customer.name;
    if(b.customer.mobile) map[k].mobile=b.customer.mobile;
  });
  (db.udharPayments||[]).forEach(function(p){
    var k=p.customerKey;
    if(k && k.indexOf('m:')===0) k='m:'+normMobile(k.slice(2));
    if(!map[k]) map[k]={key:k,name:p.name||'',mobile:p.mobile||'',pending:0,bills:[],payments:[]};
    map[k].pending=r2(map[k].pending-(Number(p.amount)||0));
    map[k].payments.push(p);
  });
  return Object.keys(map).map(function(k){return map[k];})
    .sort(function(a,b){return b.pending-a.pending;});
}
function billsInRange(db,fromISO,toISO){
  return (db.bills||[]).filter(function(b){
    return b.dateISO>=fromISO && b.dateISO<=toISO;
  }).sort(function(a,b){return a.dateISO<b.dateISO?-1:1;});
}
function paymentSummary(bills){
  var s={sale:0,cash:0,online:0,udhar:0,count:0};
  bills.forEach(function(b){
    if(b.status==='cancelled') return;
    s.sale=r2(s.sale+b.total); s.count++;
    s.cash=r2(s.cash+(Number(b.payments.cash)||0));
    s.online=r2(s.online+(Number(b.payments.online)||0));
    s.udhar=r2(s.udhar+(Number(b.payments.udhar)||0));
  });
  return s;
}
function genBarcode(existing){
  var set={}; (existing||[]).forEach(function(c){set[String(c)]=1;});
  for(var i=0;i<200;i++){
    var code='89'+String(Math.floor(1000000000+Math.random()*9000000000));
    if(!set[code]) return code;
  }
  return '89'+Date.now();
}
function isoDay(d){
  var p=function(x){return (x<10?'0':'')+x;};
  return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate());
}
function weekRange(now){ /* Somvaar se Ravivaar */
  var d=new Date(now.getFullYear(),now.getMonth(),now.getDate());
  var dow=(d.getDay()+6)%7;
  var mon=new Date(d); mon.setDate(d.getDate()-dow);
  var sun=new Date(mon); sun.setDate(mon.getDate()+6);
  return {from:isoDay(mon),to:isoDay(sun)};
}
function reportRows(db,fromISO,toISO){
  var bills=billsInRange(db,fromISO,toISO);
  var billRows=[['Bill No','Date','Customer','Mobile','Saman (items)','Subtotal','GST','Discount','Total','Cash','Online','Udhar','Status']];
  var itemMap={};
  bills.forEach(function(b){
    billRows.push([b.no,b.dateISO.slice(0,10),b.customer.name||'',b.customer.mobile||'',
      b.lines.map(function(l){return l.name+' x'+l.qty;}).join(', '),
      b.subtotal,b.gstTotal,b.discount,b.total,
      Number(b.payments.cash)||0,Number(b.payments.online)||0,Number(b.payments.udhar)||0,
      b.status==='cancelled'?'Cancel':'OK']);
    if(b.status!=='cancelled') b.lines.forEach(function(l){
      var k=l.barcode||l.name;
      if(!itemMap[k]) itemMap[k]={name:l.name,barcode:l.barcode||'',qty:0,amount:0};
      itemMap[k].qty=r2(itemMap[k].qty+(Number(l.qty)||0));
      itemMap[k].amount=r2(itemMap[k].amount+(Number(l.price)||0)*(Number(l.qty)||0));
    });
  });
  var itemRows=[['Saman','Barcode','Kitna Bika (qty)','Kitne ka Bika (Rs)']];
  Object.keys(itemMap).sort().forEach(function(k){
    var it=itemMap[k]; itemRows.push([it.name,it.barcode,it.qty,it.amount]);
  });
  var s=paymentSummary(bills);
  var summaryRows=[['Report',fromISO+' se '+toISO+' tak'],[],
    ['Total Sale (Rs)',s.sale],['Cash (Rs)',s.cash],['Online (Rs)',s.online],
    ['Udhar Diya (Rs)',s.udhar],['Total Bill',s.count],[],
    ['Udhar Baki (sab customer)',''],
    ['Customer','Mobile','Baki Udhar (Rs)']];
  udharByCustomer(db).filter(function(c){return c.pending>0.004;}).forEach(function(c){
    summaryRows.push([c.name,c.mobile,c.pending]);
  });
  return {bills:billRows,items:itemRows,summary:summaryRows,summaryObj:s,billList:bills};
}
/* ----- Customer profile + Terms + PDF (v1.1) ----- */
var DEFAULT_TERMS=[
  '1. Saman ek baar bikne ke baad 7 din ke andar, bill ke saath, badla (exchange) ja sakta hai.',
  '2. Istemal kiya hua, toota ya kharab kiya saman wapas nahi hoga.',
  '3. Udhar ka paisa samay par dena hoga. Naya udhar purana hisaab saaf hone par milega.',
  '4. Guarantee/warranty company ke niyam ke hisaab se hogi, dukan ki taraf se alag se nahi.',
  '5. Bill me koi galti ho to usi din bata dein, baad me sudhaar mushkil hoga.'
].join('\n');
function customerProfiles(db){
  var map={};
  function ensure(key,name,mobile){
    if(!map[key]) map[key]={key:key,name:'',mobile:'',visits:0,totalSpent:0,
      udharPending:0,lastISO:'',lastItems:[],bills:[]};
    if(name) map[key].name=name;
    if(mobile) map[key].mobile=mobile;
    return map[key];
  }
  (db.customers||[]).forEach(function(c){
    if(c && c.key) ensure(c.key,c.name||'',c.mobile||'');
  });
  var bills=(db.bills||[]).filter(function(b){return b.status!=='cancelled';})
    .slice().sort(function(a,b){return a.dateISO<b.dateISO?-1:1;});
  bills.forEach(function(b){
    var cust=b.customer||{};
    var mob=normMobile(cust.mobile);
    if(!mob && !(cust.name||'').trim()) return;
    var key=mob?('m:'+mob):custKey(cust.name,'');
    var p=ensure(key,(cust.name||'').trim(),mob||cust.mobile||'');
    p.visits++; p.totalSpent=r2(p.totalSpent+(Number(b.total)||0));
    p.bills.push(b);
    if(b.dateISO>=p.lastISO){
      p.lastISO=b.dateISO;
      p.lastItems=(b.lines||[]).map(function(l){return l.name;});
    }
  });
  udharByCustomer(db).forEach(function(u){
    var mob=normMobile(u.mobile);
    var key=mob?('m:'+mob):u.key;
    var p=ensure(key,u.name||'',mob||u.mobile||'');
    p.udharPending=r2(u.pending);
  });
  Object.keys(map).forEach(function(k){
    map[k].bills.sort(function(a,b){return a.dateISO<b.dateISO?1:-1;});
  });
  return Object.keys(map).map(function(k){return map[k];})
    .sort(function(a,b){return (b.lastISO||'')<(a.lastISO||'')?-1:1;});
}
function findCustomerByMobile(db,mobile){
  var mob=normMobile(mobile);
  if(mob.length<10) return null;
  var list=customerProfiles(db);
  for(var i=0;i<list.length;i++)
    if(normMobile(list[i].mobile)===mob) return list[i];
  return null;
}
function syncCustomers(db){
  /* Bills se customer registry banao/update karo (purana data bhi aa jata hai) */
  var map={};
  (db.customers||[]).forEach(function(c){ if(c&&c.key) map[c.key]=c; });
  (db.bills||[]).slice().sort(function(a,b){return a.dateISO<b.dateISO?-1:1;})
  .forEach(function(b){
    var cust=b.customer||{}, mob=normMobile(cust.mobile);
    if(!mob && !(cust.name||'').trim()) return;
    var key=mob?('m:'+mob):custKey(cust.name,'');
    if(!map[key]) map[key]={key:key,name:'',mobile:'',firstISO:b.dateISO,lastISO:b.dateISO};
    if((cust.name||'').trim()) map[key].name=cust.name.trim();
    if(mob) map[key].mobile=mob;
    map[key].lastISO=b.dateISO;
  });
  db.customers=Object.keys(map).map(function(k){return map[k];});
  return db.customers;
}
function pdfText(s){
  return String(s==null?'':s)
    .replace(/\u20B9/g,'Rs.').replace(/[\u2018\u2019]/g,"'")
    .replace(/[\u201C\u201D]/g,'"').replace(/[\u2013\u2014]/g,'-')
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g,'');
}
function pdfMoney(n){
  n=r2(n);
  return 'Rs.'+Math.abs(n).toLocaleString('en-IN',
    {minimumFractionDigits:(n%1===0?0:2),maximumFractionDigits:2});
}
function buildBillPdf(doc,settings,bill,opts){
  opts=opts||{};
  var s=settings||{}, W=210, M=14, y=0;
  var shop=pdfText(s.shopName||'Meri Dukan');
  /* Header band */
  doc.setFillColor(199,91,57); doc.rect(0,0,W,34,'F');
  doc.setTextColor(255,255,255);
  doc.setFont('helvetica','bold'); doc.setFontSize(22);
  doc.text(shop,W/2,15,{align:'center'});
  doc.setFont('helvetica','normal'); doc.setFontSize(10);
  var sub=[s.address,s.mobile?('Mob: '+s.mobile):'',s.owner?('Owner: '+s.owner):'']
    .filter(Boolean).join('  |  ');
  if(sub) doc.text(pdfText(sub),W/2,22,{align:'center'});
  doc.setFontSize(11); doc.setFont('helvetica','bold');
  doc.text('BILL / RECEIPT',W/2,29,{align:'center'});
  doc.setTextColor(43,33,24); y=42;
  /* Bill + customer info */
  doc.setFontSize(11); doc.setFont('helvetica','normal');
  var d=new Date(bill.dateISO);
  var dateStr=isNaN(d)?String(bill.dateISO):
    d.toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'})+' '+
    d.toLocaleTimeString('en-IN',{hour:'numeric',minute:'2-digit'});
  doc.text('Bill No: '+pdfText(bill.no),M,y);
  doc.text(pdfText(dateStr),W-M,y,{align:'right'}); y+=6;
  if(bill.customer && (bill.customer.name||bill.customer.mobile)){
    doc.text(pdfText('Customer: '+(bill.customer.name||'')+
      (bill.customer.mobile?' ('+bill.customer.mobile+')':'')),M,y); y+=6;
  }
  if(bill.status==='cancelled'){
    doc.setTextColor(178,58,46); doc.setFont('helvetica','bold');
    doc.text('CANCELLED BILL',M,y); doc.setTextColor(43,33,24);
    doc.setFont('helvetica','normal'); y+=6;
  }
  y+=2;
  /* Table head */
  function tableHead(){
    doc.setFillColor(247,232,224); doc.rect(M,y-5,W-2*M,8,'F');
    doc.setFont('helvetica','bold'); doc.setFontSize(10.5);
    doc.text('Saman',M+2,y);
    doc.text('Qty',118,y,{align:'right'});
    doc.text('Rate',152,y,{align:'right'});
    doc.text('Amount',W-M-2,y,{align:'right'});
    doc.setFont('helvetica','normal');
    y+=6;
  }
  tableHead();
  (bill.lines||[]).forEach(function(l){
    if(y>258){ doc.addPage(); y=18; tableHead(); }
    doc.setFontSize(11);
    var nameLines=doc.splitTextToSize(pdfText(l.name),92);
    doc.text(nameLines,M+2,y);
    doc.text(String(l.qty)+(l.unit?' '+pdfText(l.unit):''),118,y,{align:'right'});
    doc.text(pdfMoney(l.price),152,y,{align:'right'});
    doc.setFont('helvetica','bold');
    doc.text(pdfMoney(r2(l.price*l.qty)),W-M-2,y,{align:'right'});
    doc.setFont('helvetica','normal');
    y+=5.5*Math.max(1,nameLines.length)+1.5;
    doc.setDrawColor(235,223,211); doc.line(M,y-3.5,W-M,y-3.5);
  });
  y+=3;
  /* Totals */
  function totalRow(label,val,bold,size){
    doc.setFont('helvetica',bold?'bold':'normal'); doc.setFontSize(size||11);
    doc.text(label,140,y); doc.text(val,W-M-2,y,{align:'right'}); y+=6;
  }
  totalRow('Subtotal',pdfMoney(bill.subtotal));
  if(bill.gstTotal>0) totalRow('GST',pdfMoney(bill.gstTotal));
  if(bill.discount>0) totalRow('Discount','-'+pdfMoney(bill.discount));
  doc.setDrawColor(199,91,57); doc.setLineWidth(0.6);
  doc.line(138,y-4,W-M,y-4); doc.setLineWidth(0.2);
  totalRow('TOTAL',pdfMoney(bill.total),true,14);
  var pay=[];
  if(bill.payments.cash>0)pay.push('Cash: '+pdfMoney(bill.payments.cash));
  if(bill.payments.online>0)pay.push('Online: '+pdfMoney(bill.payments.online));
  if(bill.payments.udhar>0)pay.push('Udhar: '+pdfMoney(bill.payments.udhar));
  doc.setFont('helvetica','normal'); doc.setFontSize(11);
  doc.text(pdfText('Payment: '+pay.join('  |  ')),M,y); y+=8;
  /* QR + signature */
  var boxY=y;
  if(opts.qrImage){
    try{
      doc.addImage(opts.qrImage,'PNG',M,boxY,34,34);
      doc.setFontSize(8.5);
      doc.text('Online payment QR',M+17,boxY+38,{align:'center'});
    }catch(e){}
  }
  if(opts.signature){
    try{
      doc.addImage(opts.signature,'JPEG',W-M-52,boxY,52,20);
    }catch(e){}
  }
  doc.setDrawColor(120,100,85);
  doc.line(W-M-52,boxY+22,W-M,boxY+22);
  doc.setFontSize(9.5);
  doc.text(pdfText((s.owner||shop)+' ke sign'),W-M-26,boxY+27,{align:'center'});
  y=boxY+44;
  /* Terms */
  var terms=pdfText(s.terms||DEFAULT_TERMS);
  if(terms.trim()){
    if(y>240){ doc.addPage(); y=18; }
    doc.setFillColor(250,246,240); doc.rect(M,y-5,W-2*M,7,'F');
    doc.setFont('helvetica','bold'); doc.setFontSize(10.5);
    doc.text('Terms & Policy (Niyam)',M+2,y); y+=6;
    doc.setFont('helvetica','normal'); doc.setFontSize(9);
    terms.split('\n').forEach(function(line){
      doc.splitTextToSize(line,W-2*M-4).forEach(function(wl){
        if(y>282){ doc.addPage(); y=18; }
        doc.text(wl,M+2,y); y+=4.6;
      });
    });
    y+=3;
  }
  doc.setFont('helvetica','bold'); doc.setFontSize(11);
  doc.setTextColor(199,91,57);
  doc.text('Dhanyavaad! Phir aaiye.',W/2,Math.min(y+4,290),{align:'center'});
  return doc;
}
if(typeof module!=='undefined' && module.exports){
  module.exports={r2:r2,money:money,computeBill:computeBill,splitHalf:splitHalf,
    paymentForMode:paymentForMode,validatePayment:validatePayment,
    applyBillToStock:applyBillToStock,custKey:custKey,udharByCustomer:udharByCustomer,
    billsInRange:billsInRange,paymentSummary:paymentSummary,genBarcode:genBarcode,
    isoDay:isoDay,weekRange:weekRange,reportRows:reportRows,
    DEFAULT_TERMS:DEFAULT_TERMS,normMobile:normMobile,customerProfiles:customerProfiles,
    findCustomerByMobile:findCustomerByMobile,syncCustomers:syncCustomers,
    pdfText:pdfText,pdfMoney:pdfMoney,buildBillPdf:buildBillPdf};
}

/* ---------- App (browser/WebView) ---------- */
if(typeof document!=='undefined'){
(function(){
var DB_KEY='shopBillingDB.v1';
var db=loadDB();
var cart=[];               /* {itemId,name,barcode,price,qty,gst,unit} */
var payMode='cash';
var payTouched=false;
var currentBillId=null;
var currentLabelItem=null;
var currentUdharKey=null;
var udharPayMode='cash';
var scanner=null, scanContext='bill', scanBusy=false;
var pendingSignature='';      /* is bill ke liye kiya gaya sign */
var autoFilledName='';        /* mobile se khud bhara gaya naam */
var signCallback=null, signHasDrawn=false;

function defaultDB(){
  return {settings:{shopName:'',owner:'',mobile:'',address:'',upiId:'',qrImage:'',
                    terms:DEFAULT_TERMS,signature:''},
          items:[],bills:[],udharPayments:[],customers:[],seq:{bill:1}};
}
function migrateDB(d){
  var def=defaultDB();
  d=d||{};
  d.settings=Object.assign(def.settings,d.settings||{});
  if(!d.settings.terms) d.settings.terms=DEFAULT_TERMS;
  d.items=d.items||[]; d.bills=d.bills||[]; d.udharPayments=d.udharPayments||[];
  d.customers=d.customers||[];
  d.seq=d.seq||{bill:d.bills.length+1};
  syncCustomers(d);   /* purane bills se customer profile ban jata hai */
  return d;
}
function loadDB(){
  try{
    var raw=localStorage.getItem(DB_KEY);
    if(!raw) return defaultDB();
    return migrateDB(JSON.parse(raw));
  }catch(e){ return defaultDB(); }
}
function saveDB(){
  try{ localStorage.setItem(DB_KEY,JSON.stringify(db)); }
  catch(e){ toast('Data save nahi hua! Storage full ho sakta hai. Backup bana lo.'); }
}
function $(id){return document.getElementById(id);}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){
  return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function uid(){return Date.now().toString(36)+Math.random().toString(36).slice(2,8);}
var toastTimer=null;
function toast(msg){
  var t=$('toast'); t.textContent=msg; t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer=setTimeout(function(){t.classList.add('hidden');},3200);
}
function fmtDate(iso){
  var d=new Date(iso);
  return d.toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'})+' '+
         d.toLocaleTimeString('en-IN',{hour:'numeric',minute:'2-digit'});
}
function bridge(){ return (typeof Android!=='undefined')?Android:null; }

/* ----- Navigation ----- */
function showView(name){
  document.querySelectorAll('.view').forEach(function(v){v.classList.remove('active');});
  $('view-'+name).classList.add('active');
  document.querySelectorAll('.nav-btn').forEach(function(b){
    b.classList.toggle('selected',b.dataset.view===name);});
  window.scrollTo(0,0);
  if(name==='home') renderHome();
  if(name==='items') renderItems();
  if(name==='udhar') renderUdhar();
  if(name==='customers') renderCustomers();
  if(name==='reports') renderReports();
  if(name==='settings') renderSettings();
  if(name==='bill') renderCart();
}
document.querySelectorAll('.nav-btn').forEach(function(b){
  b.addEventListener('click',function(){showView(b.dataset.view);});
});
$('btnSettingsTop').addEventListener('click',function(){showView('settings');});
$('btnQuickBill').addEventListener('click',function(){showView('bill');});
$('btnQuickScan').addEventListener('click',function(){showView('bill');openScanner('bill');});
document.querySelectorAll('.close-modal').forEach(function(b){
  b.addEventListener('click',function(){$(b.dataset.close).classList.add('hidden');});
});

/* ----- Home ----- */
function renderHome(){
  $('shopNameHead').textContent=db.settings.shopName||'Meri Dukan';
  $('dateHead').textContent=new Date().toLocaleDateString('en-IN',
    {weekday:'long',day:'numeric',month:'long',year:'numeric'});
  var today=isoDay(new Date());
  var s=paymentSummary(billsInRange(db,today,today+'T23:59:59'));
  $('homeTodaySale').textContent=money(s.sale);
  $('homeTodayBills').textContent=s.count+' bill bane aaj';
  $('homeCash').textContent=money(s.cash);
  $('homeOnline').textContent=money(s.online);
  $('homeUdhar').textContent=money(s.udhar);
  var ud=udharByCustomer(db).filter(function(c){return c.pending>0.004;});
  var tot=ud.reduce(function(a,c){return r2(a+c.pending);},0);
  $('homeUdharTotal').textContent=money(tot);
  $('homeUdharCount').textContent=ud.length?ud.length+' customer ka udhar baki hai':'Koi udhar baki nahi. Bahut badhiya!';
  var low=db.items.filter(function(it){return Number(it.stock)<=(Number(it.minStock)||5);})
    .sort(function(a,b){return a.stock-b.stock;}).slice(0,8);
  $('homeLowStock').innerHTML=low.length?low.map(function(it){
    return '<div class="list-item"><div class="main-info"><div class="name">'+esc(it.name)+
      '</div><div class="sub">'+esc(it.barcode)+'</div></div>'+stockBadge(it)+'</div>';
  }).join(''):'<div class="empty">Sab saman ka stock theek hai</div>';
  var recent=db.bills.slice().sort(function(a,b){return a.dateISO<b.dateISO?1:-1;}).slice(0,6);
  $('homeRecentBills').innerHTML=recent.length?recent.map(billRowHTML).join('')
    :'<div class="empty">Abhi koi bill nahi bana.<br>Upar "+ Naya Bill" dabao.</div>';
  bindBillRows($('homeRecentBills'));
}
function stockBadge(it){
  var st=Number(it.stock)||0;
  if(st<=0) return '<span class="badge stock-out">Stock Khatam</span>';
  if(st<=(Number(it.minStock)||5)) return '<span class="badge stock-low">Sirf '+st+' '+esc(it.unit||'')+' bacha</span>';
  return '<span class="badge stock-ok">'+st+' '+esc(it.unit||'')+'</span>';
}
function payBadge(b){
  if(b.status==='cancelled') return '<span class="badge cancelled">Cancel</span>';
  var p=b.payments, kinds=[];
  if(p.cash>0)kinds.push('Cash'); if(p.online>0)kinds.push('Online'); if(p.udhar>0)kinds.push('Udhar');
  var cls=kinds.length>1?'pay-mix':(kinds[0]==='Cash'?'pay-cash':kinds[0]==='Online'?'pay-online':'pay-udhar');
  return '<span class="badge '+cls+'">'+kinds.join(' + ')+'</span>';
}
function billRowHTML(b){
  return '<div class="list-item" data-bill="'+b.id+'" style="cursor:pointer">'+
    '<div class="main-info"><div class="name">'+esc(b.no)+' &bull; '+esc(b.customer.name||'Customer')+'</div>'+
    '<div class="sub">'+fmtDate(b.dateISO)+' &bull; '+b.lines.length+' saman</div></div>'+
    '<div><div class="amt">'+money(b.total)+'</div>'+payBadge(b)+'</div></div>';
}
function bindBillRows(container){
  container.querySelectorAll('[data-bill]').forEach(function(el){
    el.addEventListener('click',function(){openBill(el.dataset.bill);});
  });
}

/* ----- Items ----- */
function findItemByBarcode(code){
  code=String(code||'').trim();
  return db.items.find(function(it){return String(it.barcode)===code;})||null;
}
function renderItems(){
  var q=$('itemSearch').value.trim().toLowerCase();
  var list=db.items.filter(function(it){
    return !q || it.name.toLowerCase().indexOf(q)>=0 ||
      String(it.barcode).indexOf(q)>=0 || (it.category||'').toLowerCase().indexOf(q)>=0;
  }).sort(function(a,b){return a.name.localeCompare(b.name);});
  $('itemCount').textContent=db.items.length+' saman stock me hai';
  $('itemList').innerHTML=list.length?list.map(function(it){
    return '<div class="card" style="margin-bottom:10px"><div class="list-item" style="border:none;padding:0">'+
      '<div class="main-info"><div class="name">'+esc(it.name)+'</div>'+
      '<div class="sub">'+esc(it.category||'')+' &bull; Barcode: '+esc(it.barcode)+'</div>'+
      '<div class="sub">Rate: <b>'+money(it.price)+'</b>'+(it.cost?' &bull; Khareed: '+money(it.cost):'')+'</div></div>'+
      stockBadge(it)+'</div>'+
      '<div class="item-actions">'+
      '<button class="btn" data-label="'+it.id+'">&#127991; Label</button>'+
      '<button class="btn" data-edit="'+it.id+'">Badlo</button>'+
      '<button class="btn danger" data-del="'+it.id+'">Hatao</button></div></div>';
  }).join(''):'<div class="empty">Koi saman nahi mila.<br>"+ Naya Saman Add Karo" se pehla saman dalo.</div>';
  $('itemList').querySelectorAll('[data-label]').forEach(function(b){
    b.addEventListener('click',function(){openLabel(b.dataset.label);});});
  $('itemList').querySelectorAll('[data-edit]').forEach(function(b){
    b.addEventListener('click',function(){openItemForm(b.dataset.edit);});});
  $('itemList').querySelectorAll('[data-del]').forEach(function(b){
    b.addEventListener('click',function(){
      var it=db.items.find(function(x){return x.id===b.dataset.del;});
      if(it && confirm('"'+it.name+'" ko stock se hata dein? Purane bill par asar nahi padega.')){
        db.items=db.items.filter(function(x){return x.id!==it.id;});
        saveDB(); renderItems(); toast('Saman hata diya');
      }
    });});
}
$('itemSearch').addEventListener('input',renderItems);
$('btnAddItem').addEventListener('click',function(){openItemForm(null);});
$('btnItemScan').addEventListener('click',function(){openScanner('itemSearch');});

function openItemForm(id){
  var it=id?db.items.find(function(x){return x.id===id;}):null;
  $('itemModalTitle').textContent=it?'Saman Badlo':'Naya Saman';
  $('itId').value=it?it.id:'';
  $('itName').value=it?it.name:'';
  $('itCategory').value=it?(it.category||''):'';
  $('itBarcode').value=it?it.barcode:'';
  $('itPrice').value=it?it.price:'';
  $('itCost').value=it?(it.cost||''):'';
  $('itStock').value=it?it.stock:0;
  $('itUnit').value=it?(it.unit||'piece'):'piece';
  $('itGst').value=it?(it.gst||0):0;
  $('itMinStock').value=it?(it.minStock!=null?it.minStock:5):5;
  $('itemModal').classList.remove('hidden');
}
$('btnItGenBarcode').addEventListener('click',function(){
  $('itBarcode').value=genBarcode(db.items.map(function(i){return i.barcode;}));
});
$('btnItScan').addEventListener('click',function(){openScanner('itemForm');});
$('btnSaveItem').addEventListener('click',function(){
  var name=$('itName').value.trim();
  var price=Number($('itPrice').value);
  if(!name){toast('Saman ka naam likho');return;}
  if(!(price>0)){toast('Bechne ka rate likho');return;}
  var id=$('itId').value;
  var barcode=$('itBarcode').value.trim()||
    genBarcode(db.items.map(function(i){return i.barcode;}));
  var dup=db.items.find(function(i){return String(i.barcode)===barcode && i.id!==id;});
  if(dup){toast('Ye barcode pehle se "'+dup.name+'" ka hai. Dusra number do.');return;}
  var data={name:name,category:$('itCategory').value.trim(),barcode:barcode,
    price:r2(price),cost:r2(Number($('itCost').value)||0),
    stock:r2(Number($('itStock').value)||0),unit:$('itUnit').value,
    gst:r2(Number($('itGst').value)||0),minStock:Number($('itMinStock').value)||0};
  if(id){
    var it=db.items.find(function(x){return x.id===id;});
    Object.assign(it,data); toast('Saman update ho gaya');
  }else{
    data.id=uid(); db.items.push(data); toast('Saman add ho gaya. Label bana ke chipka do!');
  }
  saveDB();
  $('itemModal').classList.add('hidden');
  renderItems();
});

/* ----- Barcode / QR label ----- */
function drawQR(canvas,text,size){
  try{
    var qr=qrcode(0,'M'); qr.addData(String(text)); qr.make();
    var n=qr.getModuleCount(), cell=Math.floor(size/n), dim=cell*n;
    canvas.width=dim; canvas.height=dim;
    var ctx=canvas.getContext('2d');
    ctx.fillStyle='#fff'; ctx.fillRect(0,0,dim,dim);
    ctx.fillStyle='#000';
    for(var r=0;r<n;r++)for(var c=0;c<n;c++)
      if(qr.isDark(r,c)) ctx.fillRect(c*cell,r*cell,cell,cell);
    return true;
  }catch(e){ return false; }
}
function labelHTML(it,idx){
  return '<div class="label-card"><div class="lshop">'+esc(db.settings.shopName||'Meri Dukan')+'</div>'+
    '<div class="lname">'+esc(it.name)+'</div>'+
    '<div class="lprice">'+money(it.price)+'</div>'+
    '<svg id="labelBarcode'+idx+'"></svg><br>'+
    '<canvas id="labelQr'+idx+'"></canvas>'+
    '<div>'+esc(it.barcode)+'</div></div>';
}
function paintLabel(it,idx){
  try{
    JsBarcode('#labelBarcode'+idx,String(it.barcode),
      {format:'CODE128',width:2,height:52,displayValue:false,margin:4});
  }catch(e){}
  var c=$('labelQr'+idx); if(c) drawQR(c,it.barcode,180);
}
function openLabel(id){
  currentLabelItem=db.items.find(function(x){return x.id===id;});
  if(!currentLabelItem) return;
  $('labelPreview').innerHTML=labelHTML(currentLabelItem,'P');
  paintLabel(currentLabelItem,'P');
  $('labelModal').classList.remove('hidden');
}
$('btnPrintLabels').addEventListener('click',function(){
  if(!currentLabelItem) return;
  var qty=Math.max(1,Math.min(200,Number($('labelQty').value)||1));
  var html='';
  for(var i=0;i<qty;i++) html+=labelHTML(currentLabelItem,i);
  $('printArea').innerHTML=html;
  for(var j=0;j<qty;j++) paintLabel(currentLabelItem,j);
  doPrint();
});
function doPrint(){
  var b=bridge();
  if(b && b.printPage){ b.printPage(); }
  else window.print();
}

/* ----- Scanner ----- */
function openScanner(context){
  scanContext=context; scanBusy=false;
  $('scanModal').classList.remove('hidden');
  $('scanMsg').textContent='Camera ke saamne barcode rakho';
  var b=bridge();
  if(b && b.requestCamera) b.requestCamera();
  setTimeout(startScanner,350);
}
function startScanner(){
  if(typeof Html5Qrcode==='undefined'){
    $('scanMsg').textContent='Scanner load nahi hua. Number type karke kaam chalao.';
    return;
  }
  try{
    scanner=new Html5Qrcode('scannerBox');
    var formats=null;
    if(typeof Html5QrcodeSupportedFormats!=='undefined'){
      formats=[Html5QrcodeSupportedFormats.CODE_128,Html5QrcodeSupportedFormats.CODE_39,
        Html5QrcodeSupportedFormats.EAN_13,Html5QrcodeSupportedFormats.EAN_8,
        Html5QrcodeSupportedFormats.UPC_A,Html5QrcodeSupportedFormats.UPC_E,
        Html5QrcodeSupportedFormats.QR_CODE];
    }
    scanner.start({facingMode:'environment'},
      {fps:10,qrbox:{width:260,height:170},formatsToSupport:formats},
      onScanSuccess,
      function(){})
    .catch(function(err){
      $('scanMsg').textContent='Camera nahi khula. Phone Settings me is app ko Camera permission do, ya number type karo.';
    });
  }catch(e){
    $('scanMsg').textContent='Camera nahi khula. Number type karke bill banao.';
  }
}
function stopScanner(){
  if(scanner){
    var s=scanner; scanner=null;
    s.stop().then(function(){try{s.clear();}catch(e){}}).catch(function(){});
  }
}
function closeScanner(){ stopScanner(); $('scanModal').classList.add('hidden'); }
$('btnCloseScan').addEventListener('click',closeScanner);
$('btnScanManual').addEventListener('click',function(){
  closeScanner();
  if(scanContext==='bill'){ showView('bill'); $('billSearch').focus(); }
  if(scanContext==='itemForm'){ $('itBarcode').focus(); }
  if(scanContext==='itemSearch'){ showView('items'); $('itemSearch').focus(); }
});
function onScanSuccess(code){
  if(scanBusy) return; scanBusy=true;
  code=String(code).trim();
  if(navigator.vibrate) navigator.vibrate(120);
  closeScanner();
  if(scanContext==='itemForm'){
    $('itBarcode').value=code; toast('Barcode mil gaya: '+code); return;
  }
  if(scanContext==='itemSearch'){
    showView('items'); $('itemSearch').value=code; renderItems(); return;
  }
  /* bill */
  showView('bill');
  var it=findItemByBarcode(code);
  if(it){ addToCart(it); toast(it.name+' bill me add ho gaya'); }
  else{
    toast('Ye barcode stock me nahi hai. Pehle saman add karo.');
    openItemForm(null); $('itBarcode').value=code;
  }
}

/* ----- Signature pad (safed page, ungli se sign) ----- */
function openSignPad(title,callback){
  signCallback=callback; signHasDrawn=false;
  $('signModalTitle').textContent=title||'Sign Karo';
  $('signModal').classList.remove('hidden');
  setTimeout(setupSignCanvas,60);
}
function setupSignCanvas(){
  var c=$('signCanvas');
  var w=c.clientWidth||320, h=220, dpr=window.devicePixelRatio||1;
  c.width=w*dpr; c.height=h*dpr; c.style.height=h+'px';
  var ctx=c.getContext('2d');
  ctx.scale(dpr,dpr);
  ctx.fillStyle='#fff'; ctx.fillRect(0,0,w,h);
  ctx.strokeStyle='#1a2a6b'; ctx.lineWidth=2.6;
  ctx.lineCap='round'; ctx.lineJoin='round';
  var drawing=false,last=null;
  function pos(e){
    var r=c.getBoundingClientRect();
    return {x:e.clientX-r.left,y:e.clientY-r.top};
  }
  c.onpointerdown=function(e){
    e.preventDefault(); drawing=true; last=pos(e);
    if(c.setPointerCapture) try{c.setPointerCapture(e.pointerId);}catch(err){}
  };
  c.onpointermove=function(e){
    if(!drawing) return;
    e.preventDefault();
    var p=pos(e);
    ctx.beginPath(); ctx.moveTo(last.x,last.y); ctx.lineTo(p.x,p.y); ctx.stroke();
    last=p; signHasDrawn=true;
  };
  c.onpointerup=c.onpointercancel=function(){drawing=false;};
}
function signCanvasData(){
  /* Chhota karke JPEG banao taaki localStorage na bhare */
  var src=$('signCanvas');
  var out=document.createElement('canvas');
  out.width=600; out.height=220;
  var ctx=out.getContext('2d');
  ctx.fillStyle='#fff'; ctx.fillRect(0,0,600,220);
  ctx.drawImage(src,0,0,600,220);
  return out.toDataURL('image/jpeg',0.72);
}
$('btnSignClear').addEventListener('click',function(){
  signHasDrawn=false; setupSignCanvas();
});
$('btnSignCancel').addEventListener('click',function(){
  $('signModal').classList.add('hidden'); signCallback=null;
});
$('btnSignDone').addEventListener('click',function(){
  if(!signHasDrawn){ toast('Pehle safed page par ungli se sign karo'); return; }
  var data=signCanvasData();
  $('signModal').classList.add('hidden');
  var cb=signCallback; signCallback=null;
  if(cb) cb(data);
});
function updateBillSignPreview(){
  var img=pendingSignature||db.settings.signature||'';
  $('billSignPreview').classList.toggle('hidden',!img);
  if(img) $('billSignPreviewImg').src=img;
  $('billSignNote').textContent=pendingSignature
    ? 'Is bill par tumhara sign lag jayega'
    : (db.settings.signature
        ? 'Settings wala sign apne aap lag jayega. Naya sign karna ho to button dabao'
        : 'Sign karoge to bill, print aur PDF par dikhega (bina sign ke bhi bill banega)');
}
$('btnBillSign').addEventListener('click',function(){
  openSignPad('Bill Par Sign Karo',function(data){
    pendingSignature=data; updateBillSignPreview();
    toast('Sign ho gaya. Bill save karte hi bill par lag jayega.');
  });
});
$('btnBillSignClear').addEventListener('click',function(){
  pendingSignature=''; updateBillSignPreview();
});

/* ----- Customer pehchan (mobile number se) ----- */
function onCustMobileInput(){
  var mob=normMobile($('custMobile').value);
  var box=$('custProfileBox');
  if(mob.length<10){ box.classList.add('hidden'); box.innerHTML=''; return; }
  var p=findCustomerByMobile(db,mob);
  if(!p){
    box.classList.remove('hidden');
    box.innerHTML='<b>Naya customer</b> &mdash; bill bante hi iski profile ban jayegi.';
    return;
  }
  if(p.name && (!$('custName').value.trim() || $('custName').value.trim()===autoFilledName)){
    $('custName').value=p.name; autoFilledName=p.name;
  }
  box.classList.remove('hidden');
  box.innerHTML='<b>'+esc(p.name||'Purana Customer')+'</b> &mdash; pehle '+
    p.visits+' baar kharida, kul '+money(p.totalSpent)+
    (p.udharPending>0.004?'<br><span class="warn"><b>Udhar baki: '+money(p.udharPending)+'</b></span>':'')+
    (p.lastISO?'<br>Last kharid: '+fmtDate(p.lastISO):'')+
    (p.lastItems&&p.lastItems.length?'<br>Pichhli baar liya: '+esc(p.lastItems.join(', ')):'');
}

/* ----- Billing ----- */
function addToCart(it){
  var line=cart.find(function(l){return l.itemId===it.id;});
  if(line) line.qty=r2(line.qty+1);
  else cart.push({itemId:it.id,name:it.name,barcode:it.barcode,price:it.price,
                  qty:1,gst:it.gst||0,unit:it.unit||'piece'});
  renderCart();
}
$('btnBillScan').addEventListener('click',function(){openScanner('bill');});
$('billSearch').addEventListener('input',function(){
  var q=this.value.trim().toLowerCase(), box=$('billSearchResults');
  if(!q){box.innerHTML='';return;}
  var exact=findItemByBarcode(q);
  var list=db.items.filter(function(it){
    return it.name.toLowerCase().indexOf(q)>=0||String(it.barcode).indexOf(q)>=0;
  }).slice(0,8);
  box.innerHTML=list.length?list.map(function(it){
    return '<button class="search-hit" data-add="'+it.id+'"><span><b>'+esc(it.name)+'</b>'+
      '<br><span class="muted">'+esc(it.barcode)+' &bull; stock '+it.stock+'</span></span>'+
      '<b>'+money(it.price)+'</b></button>';
  }).join(''):'<div class="muted">Saman nahi mila. Saman tab me add karo, ya manual add karo.</div>';
  box.querySelectorAll('[data-add]').forEach(function(b){
    b.addEventListener('click',function(){
      var it=db.items.find(function(x){return x.id===b.dataset.add;});
      if(it){addToCart(it);$('billSearch').value='';box.innerHTML='';}
    });});
  if(exact && q===String(exact.barcode)){
    /* pura barcode type karte hi hint */
    box.innerHTML='<div class="muted">Barcode mil gaya &mdash; upar wale saman par tap karo</div>'+box.innerHTML;
  }
});
$('btnManualItem').addEventListener('click',function(){
  var name=prompt('Saman ka naam likho:');
  if(!name) return;
  var price=Number(prompt('Rate kitna hai? (Rs)'));
  if(!(price>0)){toast('Rate sahi likho');return;}
  cart.push({itemId:null,name:name,barcode:'',price:r2(price),qty:1,gst:0,unit:'piece'});
  renderCart();
});
$('custMobile').addEventListener('input',onCustMobileInput);
function renderCart(){
  updateBillSignPreview();
  $('cartCount').textContent=cart.length?'('+cart.length+' saman)':'';
  $('cartList').innerHTML=cart.length?cart.map(function(l,i){
    return '<div class="cart-line"><div class="info"><div class="name">'+esc(l.name)+'</div>'+
      '<div class="sub">&#8377;<input class="price-edit" type="number" inputmode="decimal" min="0" value="'+l.price+'" data-price="'+i+'"> / '+esc(l.unit||'piece')+
      (l.gst?' &bull; GST '+l.gst+'%':'')+'</div></div>'+
      '<div class="qty-ctrl"><button data-dec="'+i+'">-</button>'+
      '<input type="number" inputmode="decimal" min="0" value="'+l.qty+'" data-qty="'+i+'">'+
      '<button data-inc="'+i+'">+</button></div>'+
      '<div class="line-amt">'+money(l.price*l.qty)+'</div>'+
      '<button class="remove" data-remove="'+i+'">&#10005;</button></div>';
  }).join(''):'<div class="empty">Bill khali hai.<br>Barcode scan karo ya saman ka naam likho.</div>';
  $('cartList').querySelectorAll('[data-inc]').forEach(function(b){
    b.addEventListener('click',function(){cart[+b.dataset.inc].qty=r2(cart[+b.dataset.inc].qty+1);renderCart();});});
  $('cartList').querySelectorAll('[data-dec]').forEach(function(b){
    b.addEventListener('click',function(){
      var l=cart[+b.dataset.dec]; l.qty=r2(l.qty-1);
      if(l.qty<=0) cart.splice(+b.dataset.dec,1);
      renderCart();});});
  $('cartList').querySelectorAll('[data-qty]').forEach(function(inp){
    inp.addEventListener('change',function(){
      var v=Number(inp.value);
      if(v>0) cart[+inp.dataset.qty].qty=r2(v);
      renderCart();});});
  $('cartList').querySelectorAll('[data-price]').forEach(function(inp){
    inp.addEventListener('change',function(){
      var v=Number(inp.value);
      if(v>=0) cart[+inp.dataset.price].price=r2(v);
      renderCart();});});
  $('cartList').querySelectorAll('[data-remove]').forEach(function(b){
    b.addEventListener('click',function(){cart.splice(+b.dataset.remove,1);renderCart();});});
  updateTotals();
}
function currentTotals(){
  return computeBill(cart,Number($('billDiscount').value)||0);
}
function updateTotals(){
  var t=currentTotals();
  $('billSubtotal').textContent=money(t.subtotal);
  $('billGst').textContent=money(t.gstTotal);
  $('billGstRow').style.display=t.gstTotal>0?'flex':'none';
  $('billTotal').textContent=money(t.total);
  if(!payTouched){
    var p=paymentForMode(payMode,t.total);
    $('payCash').value=p.cash||''; $('payOnline').value=p.online||''; $('payUdhar').value=p.udhar||'';
  }
  updatePayMsg();
}
$('billDiscount').addEventListener('input',updateTotals);
document.querySelectorAll('#payModes .mode-btn').forEach(function(b){
  b.addEventListener('click',function(){
    payMode=b.dataset.mode; payTouched=false;
    document.querySelectorAll('#payModes .mode-btn').forEach(function(x){
      x.classList.toggle('selected',x===b);});
    updateTotals();
  });
});
['payCash','payOnline','payUdhar'].forEach(function(id){
  $(id).addEventListener('input',function(){payTouched=true;updatePayMsg();});
});
function readPayment(){
  return {cash:r2(Number($('payCash').value)||0),
          online:r2(Number($('payOnline').value)||0),
          udhar:r2(Number($('payUdhar').value)||0)};
}
function updatePayMsg(){
  var t=currentTotals(), p=readPayment(), v=validatePayment(t.total,p);
  var msg=$('payBalanceMsg');
  if(t.total<=0) msg.textContent='';
  else if(v.ok) msg.innerHTML='<span style="color:var(--green);font-weight:700">Payment pura hai &#10003;</span>';
  else if(v.diff>0) msg.innerHTML='<span style="color:var(--warn);font-weight:700">'+money(v.diff)+' aur baki hai &mdash; cash/online/udhar me dalo</span>';
  else msg.innerHTML='<span style="color:var(--red);font-weight:700">'+money(-v.diff)+' zyada dal diya hai</span>';
  /* QR dikhao jab online paisa hai */
  var showQr=p.online>0 && (db.settings.qrImage||db.settings.upiId);
  $('payQrBox').classList.toggle('hidden',!showQr);
  if(showQr){
    if(db.settings.qrImage){
      $('payQrImg').src=db.settings.qrImage;
      $('payQrImg').classList.remove('hidden');
      $('payQrCanvas').classList.add('hidden');
      $('payQrNote').textContent='Online amount: '+money(p.online)+' (customer ko amount batana)';
    }else{
      $('payQrImg').classList.add('hidden');
      var c=$('payQrCanvas'); c.classList.remove('hidden');
      var upi='upi://pay?pa='+encodeURIComponent(db.settings.upiId)+
        '&pn='+encodeURIComponent(db.settings.shopName||'Shop')+
        '&am='+p.online.toFixed(2)+'&cu=INR';
      drawQR(c,upi,260);
      $('payQrNote').textContent='Amount '+money(p.online)+' QR me pehle se bhara hai';
    }
  }
}
$('btnSaveBill').addEventListener('click',function(){
  if(!cart.length){toast('Pehle bill me saman add karo');return;}
  var t=currentTotals(), p=readPayment(), v=validatePayment(t.total,p);
  var custName=$('custName').value.trim(), custMobile=$('custMobile').value.trim();
  if(!v.ok){
    if(v.diff>0 && confirm(money(v.diff)+' baki hai. Kya ye baki paisa UDHAR me dal dein?')){
      p.udhar=r2(p.udhar+v.diff); $('payUdhar').value=p.udhar; updatePayMsg();
    }else{ toast('Payment ka total bill ke total ke barabar karo'); return; }
  }
  if(p.udhar>0 && !custName && !custMobile){
    toast('Udhar ke liye customer ka naam ya mobile likho'); $('custName').focus(); return;
  }
  var lowWarn=cart.filter(function(l){
    if(!l.itemId) return false;
    var it=db.items.find(function(x){return x.id===l.itemId;});
    return it && Number(it.stock)<l.qty;
  });
  if(lowWarn.length && !confirm('Stock kam hai: '+lowWarn.map(function(l){return l.name;}).join(', ')+
      '.\nPhir bhi bill bana dein? Stock minus me chala jayega.')) return;
  var bill={id:uid(),no:'SB-'+String(db.seq.bill).padStart(4,'0'),
    dateISO:new Date().toISOString(),
    customer:{name:custName,mobile:custMobile},
    lines:cart.map(function(l){return {itemId:l.itemId,name:l.name,barcode:l.barcode,
      price:l.price,qty:l.qty,gst:l.gst||0,unit:l.unit||'piece'};}),
    subtotal:t.subtotal,gstTotal:t.gstTotal,discount:t.discount,total:t.total,
    payments:p,status:'saved',
    signature:pendingSignature||db.settings.signature||''};
  db.seq.bill++;
  db.bills.push(bill);
  applyBillToStock(db.items,bill,-1);
  syncCustomers(db);   /* customer profile save/update */
  saveDB();
  cart=[]; payTouched=false; pendingSignature=''; autoFilledName='';
  $('custName').value=''; $('custMobile').value=''; $('billDiscount').value=0;
  $('custProfileBox').classList.add('hidden'); $('custProfileBox').innerHTML='';
  $('billSearch').value=''; $('billSearchResults').innerHTML='';
  renderCart();
  toast('Bill '+bill.no+' save ho gaya: '+money(bill.total));
  openBill(bill.id);
});

/* ----- Bill view / print / share / cancel ----- */
function receiptHTML(b){
  var s=db.settings;
  var rows=b.lines.map(function(l){
    return '<tr><td>'+esc(l.name)+'<br><span class="muted">'+money(l.price)+' x '+l.qty+' '+esc(l.unit||'')+'</span></td>'+
      '<td>'+money(l.price*l.qty)+'</td></tr>';
  }).join('');
  var pay=[];
  if(b.payments.cash>0)pay.push('Cash: '+money(b.payments.cash));
  if(b.payments.online>0)pay.push('Online: '+money(b.payments.online));
  if(b.payments.udhar>0)pay.push('Udhar: '+money(b.payments.udhar));
  var qr='';
  if(b.payments.online>0 && s.qrImage)
    qr='<div class="qr-box"><img src="'+s.qrImage+'" alt="Payment QR"><div class="muted">Online payment ke liye scan karo</div></div>';
  var sign=b.signature||s.signature||'';
  var signHTML='<div class="sign-block">'+
    (sign?'<img class="sign-img" src="'+sign+'" alt="Sign">':'<div class="sign-empty"></div>')+
    '<div class="sign-line"></div>'+
    '<div class="rsub">'+esc(s.owner||s.shopName||'Dukandar')+' ke sign</div></div>';
  var terms=(s.terms||DEFAULT_TERMS).trim();
  var termsHTML=terms?'<div class="terms-box"><b>Terms &amp; Policy (Niyam)</b><br>'+
    esc(terms).replace(/\n/g,'<br>')+'</div>':'';
  return '<div class="receipt"><div class="rshop">'+esc(s.shopName||'Meri Dukan')+'</div>'+
    '<div class="rsub">'+esc(s.address||'')+
    (s.mobile?'<br>Mob: '+esc(s.mobile):'')+
    (s.owner?'<br>Owner: '+esc(s.owner):'')+'</div>'+
    '<div class="rbilltitle">BILL / RECEIPT</div>'+
    '<div class="rsub">Bill '+esc(b.no)+' &bull; '+fmtDate(b.dateISO)+
    (b.customer.name?'<br>Customer: '+esc(b.customer.name):'')+
    (b.customer.mobile?' ('+esc(b.customer.mobile)+')':'')+
    (b.status==='cancelled'?'<br><b style="color:var(--red)">CANCELLED</b>':'')+'</div>'+
    '<table>'+rows+'</table>'+
    '<div class="rsub" style="text-align:right">Subtotal: '+money(b.subtotal)+
    (b.gstTotal>0?'<br>GST: '+money(b.gstTotal):'')+
    (b.discount>0?'<br>Discount: -'+money(b.discount):'')+'</div>'+
    '<div class="rtotal"><span>Total</span><span>'+money(b.total)+'</span></div>'+
    '<div class="rsub" style="text-align:left;margin-top:6px">Payment: '+pay.join(' &bull; ')+'</div>'+
    qr+signHTML+termsHTML+
    '<div class="rthanks">Dhanyavaad! Phir aaiye.</div></div>';
}
function billText(b){
  var s=db.settings, lines=[];
  lines.push('*'+(s.shopName||'Meri Dukan')+'*');
  lines.push('Bill '+b.no+' | '+fmtDate(b.dateISO));
  if(b.customer.name) lines.push('Customer: '+b.customer.name);
  lines.push('----------------');
  b.lines.forEach(function(l){
    lines.push(l.name+' x'+l.qty+' = '+money(l.price*l.qty));
  });
  lines.push('----------------');
  if(b.discount>0) lines.push('Discount: -'+money(b.discount));
  lines.push('*Total: '+money(b.total)+'*');
  var pay=[];
  if(b.payments.cash>0)pay.push('Cash '+money(b.payments.cash));
  if(b.payments.online>0)pay.push('Online '+money(b.payments.online));
  if(b.payments.udhar>0)pay.push('Udhar '+money(b.payments.udhar));
  lines.push(pay.join(' | '));
  lines.push('Dhanyavaad! Phir aaiye.');
  var terms=(s.terms||'').trim();
  if(terms){ lines.push(''); lines.push('Terms & Policy:'); lines.push(terms); }
  return lines.join('\n');
}
function openBill(id){
  var b=db.bills.find(function(x){return x.id===id;});
  if(!b) return;
  currentBillId=id;
  $('billModalTitle').textContent='Bill '+b.no;
  $('billReceipt').innerHTML=receiptHTML(b);
  $('btnCancelBill').style.display=b.status==='cancelled'?'none':'block';
  $('billModal').classList.remove('hidden');
}
$('btnPrintBill').addEventListener('click',function(){
  var b=db.bills.find(function(x){return x.id===currentBillId;});
  if(!b) return;
  $('printArea').innerHTML=receiptHTML(b);
  doPrint();
});
$('btnShareBill').addEventListener('click',function(){
  var b=db.bills.find(function(x){return x.id===currentBillId;});
  if(!b) return;
  var text=billText(b), br=bridge();
  if(br && br.shareText) br.shareText(text);
  else if(navigator.share) navigator.share({text:text}).catch(function(){});
  else toast('Share is phone par available nahi');
});
$('btnSignBillLater').addEventListener('click',function(){
  var b=db.bills.find(function(x){return x.id===currentBillId;});
  if(!b) return;
  openSignPad('Bill '+b.no+' Par Sign Karo',function(data){
    b.signature=data; saveDB();
    $('billReceipt').innerHTML=receiptHTML(b);
    toast('Sign bill par lag gaya');
  });
});
$('btnPdfBill').addEventListener('click',function(){
  var b=db.bills.find(function(x){return x.id===currentBillId;});
  if(!b) return;
  if(typeof window.jspdf==='undefined' || !window.jspdf.jsPDF){
    toast('PDF wala hissa load nahi hua. Print se "Save as PDF" kar lo.'); return;
  }
  try{
    var qrImage='';
    if(b.payments.online>0){
      if(db.settings.qrImage) qrImage=db.settings.qrImage;
      else if(db.settings.upiId){
        var c=document.createElement('canvas');
        var upi='upi://pay?pa='+encodeURIComponent(db.settings.upiId)+
          '&pn='+encodeURIComponent(db.settings.shopName||'Shop')+
          '&am='+Number(b.payments.online).toFixed(2)+'&cu=INR';
        if(drawQR(c,upi,300)) qrImage=c.toDataURL('image/png');
      }
    }
    var doc=new window.jspdf.jsPDF({unit:'mm',format:'a4'});
    buildBillPdf(doc,db.settings,b,
      {qrImage:qrImage,signature:b.signature||db.settings.signature||''});
    var uri=doc.output('datauristring');
    var b64=uri.substring(uri.indexOf(',')+1);
    saveFileBridge('Bill-'+b.no+'.pdf',b64,'application/pdf');
    toast('Bill PDF Downloads me save ho rahi hai. Wahan se print bhi kar sakte ho.');
  }catch(e){ toast('PDF banane me dikkat: '+e.message); }
});
$('btnCancelBill').addEventListener('click',function(){
  var b=db.bills.find(function(x){return x.id===currentBillId;});
  if(!b || b.status==='cancelled') return;
  if(!confirm('Bill '+b.no+' cancel kar dein? Saman stock me wapas aa jayega aur udhar bhi hat jayega.')) return;
  b.status='cancelled';
  applyBillToStock(db.items,b,+1);
  saveDB();
  $('billModal').classList.add('hidden');
  toast('Bill cancel ho gaya, stock wapas aa gaya');
  renderHome();
});

/* ----- Grahak (customer profiles) ----- */
function renderCustomers(){
  var list=customerProfiles(db);
  $('custTotalCount').textContent=list.length
    ? list.length+' grahak ki profile hai'
    : 'Abhi koi grahak nahi. Bill banate hi profile ban jayegi.';
  var q=$('custSearch').value.trim().toLowerCase();
  var shown=list.filter(function(c){
    return !q||(c.name||'').toLowerCase().indexOf(q)>=0||(c.mobile||'').indexOf(q)>=0;});
  $('custList').innerHTML=shown.length?shown.map(function(c){
    return '<div class="card" style="margin-bottom:10px"><div class="list-item" style="border:none;padding:0;cursor:pointer" data-cust="'+esc(c.key)+'">'+
      '<div class="main-info"><div class="name">'+esc(c.name||'Customer')+'</div>'+
      '<div class="sub">'+esc(c.mobile||'Mobile nahi diya')+' &bull; '+c.visits+' baar kharida'+
      (c.lastISO?' &bull; last: '+fmtDate(c.lastISO):'')+'</div>'+
      (c.lastItems&&c.lastItems.length?'<div class="sub">Pichhli baar: '+esc(c.lastItems.join(', '))+'</div>':'')+
      '</div><div><div class="amt">'+money(c.totalSpent)+'</div>'+
      (c.udharPending>0.004?'<span class="badge pay-udhar">Udhar '+money(c.udharPending)+'</span>':'')+
      '</div></div></div>';
  }).join(''):'<div class="empty">Koi grahak nahi mila</div>';
  $('custList').querySelectorAll('[data-cust]').forEach(function(el){
    el.addEventListener('click',function(){openCustomer(el.dataset.cust);});});
}
$('custSearch').addEventListener('input',renderCustomers);
function openCustomer(key){
  var c=customerProfiles(db).find(function(x){return x.key===key;});
  if(!c) return;
  $('custModalTitle').textContent=(c.name||'Customer')+' ki Profile';
  var html='<div class="pay-row">'+
    '<div class="pay-chip"><span>Kitni baar kharida</span><b>'+c.visits+' baar</b></div>'+
    '<div class="pay-chip cash"><span>Kul kharid</span><b>'+money(c.totalSpent)+'</b></div>'+
    '<div class="pay-chip udhar"><span>Udhar baki</span><b>'+money(c.udharPending)+'</b></div></div>'+
    (c.mobile?'<div class="muted">Mobile: '+esc(c.mobile)+'</div>':'')+
    (c.lastISO?'<div class="muted">Last kharid: '+fmtDate(c.lastISO)+
      (c.lastItems&&c.lastItems.length?' &mdash; '+esc(c.lastItems.join(', ')):'')+'</div>':'')+
    '<div class="card-title" style="margin-top:12px">Puri Kharid History</div>'+
    (c.bills.length?c.bills.map(function(b){
      return '<div class="list-item" data-cbill="'+b.id+'" style="cursor:pointer">'+
        '<div class="main-info"><div class="name">'+esc(b.no)+' &bull; '+fmtDate(b.dateISO)+'</div>'+
        '<div class="sub">'+esc(b.lines.map(function(l){return l.name+' x'+l.qty;}).join(', '))+'</div></div>'+
        '<div><div class="amt">'+money(b.total)+'</div>'+payBadge(b)+'</div></div>';
    }).join(''):'<div class="empty">Abhi koi bill nahi</div>');
  $('custDetail').innerHTML=html;
  $('custDetail').querySelectorAll('[data-cbill]').forEach(function(el){
    el.addEventListener('click',function(){openBill(el.dataset.cbill);});});
  $('custModal').classList.remove('hidden');
}

/* ----- Udhar ----- */
function renderUdhar(){
  var list=udharByCustomer(db).filter(function(c){return c.pending>0.004;});
  var tot=list.reduce(function(a,c){return r2(a+c.pending);},0);
  $('udharTotal').textContent=money(tot);
  $('udharCustCount').textContent=list.length?list.length+' customer ka udhar baki':'Koi udhar baki nahi';
  var q=$('udharSearch').value.trim().toLowerCase();
  var shown=list.filter(function(c){
    return !q||c.name.toLowerCase().indexOf(q)>=0||(c.mobile||'').indexOf(q)>=0;});
  $('udharList').innerHTML=shown.length?shown.map(function(c){
    return '<div class="card" style="margin-bottom:10px"><div class="list-item" style="border:none;padding:0;cursor:pointer" data-udhar="'+esc(c.key)+'">'+
      '<div class="main-info"><div class="name">'+esc(c.name||'Customer')+'</div>'+
      '<div class="sub">'+esc(c.mobile||'')+' &bull; '+c.bills.length+' bill ka udhar</div></div>'+
      '<div class="amt warn">'+money(c.pending)+'</div></div></div>';
  }).join(''):'<div class="empty">Udhar wala koi customer nahi hai</div>';
  $('udharList').querySelectorAll('[data-udhar]').forEach(function(el){
    el.addEventListener('click',function(){openUdhar(el.dataset.udhar);});});
}
$('udharSearch').addEventListener('input',renderUdhar);
function openUdhar(key){
  currentUdharKey=key;
  var c=udharByCustomer(db).find(function(x){return x.key===key;});
  if(!c) return;
  $('udharModalTitle').textContent=(c.name||'Customer')+' ka Udhar';
  var html='<div class="big-amount warn">'+money(c.pending)+' baki</div>'+
    (c.mobile?'<div class="muted">Mobile: '+esc(c.mobile)+'</div>':'')+
    '<div class="card-title" style="margin-top:10px">Udhar wale Bills</div>'+
    c.bills.slice().sort(function(a,b){return a.dateISO<b.dateISO?1:-1;}).map(function(b){
      return '<div class="list-item"><div class="main-info"><div class="name">'+esc(b.no)+'</div>'+
        '<div class="sub">'+fmtDate(b.dateISO)+' &bull; Total '+money(b.total)+'</div></div>'+
        '<div class="amt">'+money(b.payments.udhar)+'</div></div>';
    }).join('');
  if(c.payments.length){
    html+='<div class="card-title" style="margin-top:10px">Pehle diye paise</div>'+
      c.payments.slice().sort(function(a,b){return a.dateISO<b.dateISO?1:-1;}).map(function(p){
        return '<div class="list-item"><div class="main-info"><div class="name">'+
          (p.mode==='online'?'Online mila':'Cash mila')+'</div>'+
          '<div class="sub">'+fmtDate(p.dateISO)+'</div></div>'+
          '<div class="amt" style="color:var(--green)">'+money(p.amount)+'</div></div>';
      }).join('');
  }
  $('udharDetail').innerHTML=html;
  $('udharPayAmount').value=c.pending>0?c.pending:'';
  $('udharModal').classList.remove('hidden');
}
document.querySelectorAll('#udharPayModes .mode-btn').forEach(function(b){
  b.addEventListener('click',function(){
    udharPayMode=b.dataset.mode;
    document.querySelectorAll('#udharPayModes .mode-btn').forEach(function(x){
      x.classList.toggle('selected',x===b);});
  });
});
$('btnUdharPay').addEventListener('click',function(){
  var amt=r2(Number($('udharPayAmount').value)||0);
  if(!(amt>0)){toast('Amount likho');return;}
  var c=udharByCustomer(db).find(function(x){return x.key===currentUdharKey;});
  if(!c) return;
  if(amt>c.pending+0.004 && !confirm('Baki udhar '+money(c.pending)+' hai, tum '+money(amt)+' le rahe ho. Theek hai?')) return;
  db.udharPayments.push({id:uid(),customerKey:c.key,name:c.name,mobile:c.mobile,
    amount:amt,mode:udharPayMode,dateISO:new Date().toISOString()});
  saveDB();
  toast(money(amt)+' mil gaya, udhar kam ho gaya');
  $('udharModal').classList.add('hidden');
  renderUdhar();
});

/* ----- Reports / Excel / Backup ----- */
function setReportRange(from,to){
  $('repFrom').value=from; $('repTo').value=to; renderReports();
}
document.querySelectorAll('#reportPresets .mode-btn').forEach(function(b){
  b.addEventListener('click',function(){
    document.querySelectorAll('#reportPresets .mode-btn').forEach(function(x){
      x.classList.toggle('selected',x===b);});
    var now=new Date(), today=isoDay(now);
    if(b.dataset.preset==='today') setReportRange(today,today);
    else if(b.dataset.preset==='week'){var w=weekRange(now);setReportRange(w.from,w.to);}
    else if(b.dataset.preset==='last7'){
      var d=new Date(now); d.setDate(d.getDate()-6); setReportRange(isoDay(d),today);}
    else if(b.dataset.preset==='month'){
      setReportRange(isoDay(new Date(now.getFullYear(),now.getMonth(),1)),
                     isoDay(new Date(now.getFullYear(),now.getMonth()+1,0)));}
  });
});
['repFrom','repTo'].forEach(function(id){
  $(id).addEventListener('change',function(){
    document.querySelectorAll('#reportPresets .mode-btn').forEach(function(x){
      x.classList.remove('selected');});
    renderReports();
  });
});
function reportRange(){
  var from=$('repFrom').value, to=$('repTo').value;
  if(!from||!to){var w=weekRange(new Date());from=w.from;to=w.to;
    $('repFrom').value=from;$('repTo').value=to;}
  return {from:from,to:to};
}
function renderReports(){
  var r=reportRange();
  var bills=billsInRange(db,r.from,r.to+'T23:59:59');
  var s=paymentSummary(bills);
  $('repSale').textContent=money(s.sale);
  $('repCash').textContent=money(s.cash);
  $('repOnline').textContent=money(s.online);
  $('repUdhar').textContent=money(s.udhar);
  $('repBillCount').textContent=s.count+' bill ('+r.from+' se '+r.to+' tak)';
  var shown=bills.slice().sort(function(a,b){return a.dateISO<b.dateISO?1:-1;});
  $('repBillList').innerHTML=shown.length?shown.map(billRowHTML).join('')
    :'<div class="empty">Is time me koi bill nahi</div>';
  bindBillRows($('repBillList'));
}
function saveFileBridge(filename,base64,mime){
  var b=bridge();
  if(b && b.saveFile){ b.saveFile(filename,base64,mime); return true; }
  /* browser fallback (testing ke liye) */
  var a=document.createElement('a');
  a.href='data:'+mime+';base64,'+base64; a.download=filename;
  document.body.appendChild(a); a.click(); a.remove();
  return true;
}
function textToBase64(text){
  return btoa(unescape(encodeURIComponent(text)));
}
$('btnExcel').addEventListener('click',function(){
  if(typeof XLSX==='undefined'){toast('Excel wala hissa load nahi hua');return;}
  var r=reportRange();
  var rows=reportRows(db,r.from,r.to+'T23:59:59');
  try{
    var wb=XLSX.utils.book_new();
    var ws1=XLSX.utils.aoa_to_sheet(rows.summary);
    ws1['!cols']=[{wch:28},{wch:18},{wch:18}];
    XLSX.utils.book_append_sheet(wb,ws1,'Summary');
    var ws2=XLSX.utils.aoa_to_sheet(rows.bills);
    ws2['!cols']=[{wch:10},{wch:12},{wch:18},{wch:14},{wch:36},{wch:11},{wch:9},{wch:11},{wch:11},{wch:11},{wch:11},{wch:11},{wch:10}];
    XLSX.utils.book_append_sheet(wb,ws2,'Bills');
    var ws3=XLSX.utils.aoa_to_sheet(rows.items);
    ws3['!cols']=[{wch:30},{wch:18},{wch:16},{wch:18}];
    XLSX.utils.book_append_sheet(wb,ws3,'Saman Bika');
    var b64=XLSX.write(wb,{bookType:'xlsx',type:'base64'});
    var fname='Shop-Billing-Report-'+r.from+'-se-'+r.to+'.xlsx';
    saveFileBridge(fname,b64,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    toast('Excel file Downloads me save ho rahi hai');
  }catch(e){ toast('Excel banane me dikkat: '+e.message); }
});
$('btnBackupExport').addEventListener('click',function(){
  var fname='Shop-Billing-Backup-'+isoDay(new Date())+'.json';
  saveFileBridge(fname,textToBase64(JSON.stringify(db,null,2)),'application/json');
  toast('Backup file Downloads me save ho rahi hai');
});
$('btnBackupImport').addEventListener('click',function(){$('backupFile').click();});
$('backupFile').addEventListener('change',function(){
  var f=this.files[0]; if(!f) return;
  var reader=new FileReader();
  reader.onload=function(){
    try{
      var d=JSON.parse(reader.result);
      if(!d || !Array.isArray(d.items) || !Array.isArray(d.bills))
        throw new Error('galat file');
      if(!confirm('Backup se data wapas layein? Abhi wala data usse badal jayega.\nSaman: '+d.items.length+', Bill: '+d.bills.length)) return;
      db=migrateDB(d);   /* purana backup bhi chalega, naye hisse jud jayenge */
      saveDB(); cart=[]; pendingSignature=''; renderCart(); renderHome();
      toast('Backup se data wapas aa gaya');
      showView('home');
    }catch(e){ toast('Ye backup file sahi nahi hai'); }
  };
  reader.readAsText(f);
  this.value='';
});

/* ----- Settings ----- */
function renderSettings(){
  var s=db.settings;
  $('setShopName').value=s.shopName||'';
  $('setOwner').value=s.owner||'';
  $('setMobile').value=s.mobile||'';
  $('setAddress').value=s.address||'';
  $('setUpi').value=s.upiId||'';
  $('setTerms').value=s.terms||DEFAULT_TERMS;
  updateQrPreview();
  updateSetSignPreview();
}
function updateSetSignPreview(){
  var has=!!db.settings.signature;
  $('setSignPreview').classList.toggle('hidden',!has);
  $('setSignEmpty').classList.toggle('hidden',has);
  if(has) $('setSignPreviewImg').src=db.settings.signature;
}
$('btnSetSign').addEventListener('click',function(){
  openSignPad('Apna Pakka Sign Karo',function(data){
    db.settings.signature=data; saveDB();
    updateSetSignPreview(); updateBillSignPreview();
    toast('Sign save ho gaya. Ab har bill par apne aap lagega.');
  });
});
$('btnSetSignRemove').addEventListener('click',function(){
  db.settings.signature=''; saveDB();
  updateSetSignPreview(); updateBillSignPreview();
  toast('Pakka sign hata diya');
});
function updateQrPreview(){
  var has=!!db.settings.qrImage;
  $('setQrPreview').classList.toggle('hidden',!has);
  $('setQrEmpty').classList.toggle('hidden',has);
  if(has) $('setQrPreview').src=db.settings.qrImage;
}
$('btnSaveSettings').addEventListener('click',function(){
  db.settings.shopName=$('setShopName').value.trim();
  db.settings.owner=$('setOwner').value.trim();
  db.settings.mobile=$('setMobile').value.trim();
  db.settings.address=$('setAddress').value.trim();
  db.settings.upiId=$('setUpi').value.trim();
  db.settings.terms=$('setTerms').value.trim()||DEFAULT_TERMS;
  saveDB(); renderHome();
  if(!db.settings.shopName) toast('Dukan ka naam likh do, wahi har bill par bada-bada dikhega');
  toast('Settings save ho gayi');
});
$('btnQrUpload').addEventListener('click',function(){$('qrFile').click();});
$('btnQrRemove').addEventListener('click',function(){
  db.settings.qrImage=''; saveDB(); updateQrPreview(); toast('QR hata diya');
});
$('qrFile').addEventListener('change',function(){
  var f=this.files[0]; if(!f) return;
  var reader=new FileReader();
  reader.onload=function(){
    var img=new Image();
    img.onload=function(){
      var max=900, scale=Math.min(1,max/Math.max(img.width,img.height));
      var c=document.createElement('canvas');
      c.width=Math.round(img.width*scale); c.height=Math.round(img.height*scale);
      c.getContext('2d').drawImage(img,0,0,c.width,c.height);
      db.settings.qrImage=c.toDataURL('image/png');
      saveDB(); updateQrPreview();
      toast('Payment QR lag gaya. Ab bill me dikhega.');
    };
    img.src=reader.result;
  };
  reader.readAsDataURL(f);
  this.value='';
});

/* ----- Start ----- */
renderHome();
renderCart();
var w=weekRange(new Date());
$('repFrom').value=w.from; $('repTo').value=w.to;
if(!db.settings.shopName && db.items.length===0){
  setTimeout(function(){
    toast('Pehle Settings me dukan ka naam aur payment QR lagao, phir Saman add karo');
  },600);
}
})();
}

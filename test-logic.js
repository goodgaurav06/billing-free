'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const L = require(path.join(__dirname, 'assets', 'app.js'));
let n = 0;
function ok(cond, msg){ assert(cond, msg); n++; console.log('PASS:', msg); }

/* Totals + GST + discount */
let t = L.computeBill([{price:100,qty:2,gst:0},{price:50,qty:1,gst:18}], 9);
ok(t.subtotal===250 && t.gstTotal===9 && t.total===250, 'computeBill subtotal/GST/discount = '+JSON.stringify(t));
t = L.computeBill([{price:33.33,qty:3,gst:0}], 0);
ok(t.total===99.99, 'computeBill rounding 99.99');

/* Payment modes */
ok(JSON.stringify(L.paymentForMode('cash',500))==='{"cash":500,"online":0,"udhar":0}','cash mode');
ok(JSON.stringify(L.paymentForMode('online',500))==='{"cash":0,"online":500,"udhar":0}','online mode');
ok(JSON.stringify(L.paymentForMode('udhar',500))==='{"cash":0,"online":0,"udhar":500}','udhar mode');
let h = L.splitHalf(501);
ok(h.cash===251 && h.online===250 && h.cash+h.online===501, 'half split odd total 251+250');
h = L.splitHalf(500);
ok(h.cash===250 && h.online===250, 'half split even total');

/* Validation incl. partial udhar */
ok(L.validatePayment(500,{cash:200,online:100,udhar:200}).ok, 'partial udhar validates');
let v = L.validatePayment(500,{cash:200,online:100,udhar:0});
ok(!v.ok && v.diff===200, 'short payment diff=200');

/* Stock decrement + restore on cancel */
let items=[{id:'a',name:'Namak',stock:10},{id:'b',name:'Cheeni',stock:3}];
let bill={lines:[{itemId:'a',qty:2},{itemId:'b',qty:1},{itemId:null,qty:5}]};
L.applyBillToStock(items,bill,-1);
ok(items[0].stock===8 && items[1].stock===2, 'stock decrement on bill save');
L.applyBillToStock(items,bill,+1);
ok(items[0].stock===10 && items[1].stock===3, 'stock restore on cancel/return');

/* Udhar ledger */
let db={bills:[
  {no:'SB-0001',dateISO:'2026-12-28T10:00:00',status:'saved',customer:{name:'Ramesh',mobile:'9876543210'},
   lines:[{name:'Namak',barcode:'111',price:100,qty:2}],subtotal:200,gstTotal:0,discount:0,total:200,
   payments:{cash:50,online:0,udhar:150}},
  {no:'SB-0002',dateISO:'2026-12-28T11:00:00',status:'cancelled',customer:{name:'Ramesh',mobile:'9876543210'},
   lines:[],subtotal:999,gstTotal:0,discount:0,total:999,payments:{cash:0,online:0,udhar:999}},
  {no:'SB-0003',dateISO:'2026-12-27T09:00:00',status:'saved',customer:{name:'Suresh',mobile:''},
   lines:[{name:'Atta',barcode:'222',price:300,qty:1}],subtotal:300,gstTotal:0,discount:0,total:300,
   payments:{cash:0,online:300,udhar:0}}
 ],
 udharPayments:[{customerKey:'m:9876543210',name:'Ramesh',mobile:'9876543210',amount:100,mode:'cash',dateISO:'2026-12-28T12:00:00'}]};
let ud=L.udharByCustomer(db);
ok(ud.length===1 && ud[0].name==='Ramesh' && ud[0].pending===50,
   'udhar ledger pending=50 (cancelled excluded, payment deducted)');

/* Week range (2026-12-28 is Monday) */
let w=L.weekRange(new Date(2026,11,28));
ok(w.from==='2026-12-28' && w.to==='2027-01-03', 'week Mon-Sun: '+w.from+'..'+w.to);
w=L.weekRange(new Date(2026,11,27)); /* Sunday */
ok(w.from==='2026-12-21' && w.to==='2026-12-27', 'week for Sunday: '+w.from+'..'+w.to);

/* Report rows */
let rows=L.reportRows(db,'2026-12-27','2026-12-28T23:59:59');
ok(rows.summaryObj.sale===500 && rows.summaryObj.cash===50 &&
   rows.summaryObj.online===300 && rows.summaryObj.udhar===150 && rows.summaryObj.count===2,
   'report summary sale/cash/online/udhar');
ok(rows.bills.length===4, 'report bill rows header+3');
let namak=rows.items.find(r=>r[0]==='Namak');
ok(namak && namak[2]===2 && namak[3]===200, 'items-sold aggregation');

/* Barcode generation uniqueness */
let existing=['890000000001'], codes=new Set();
for(let i=0;i<500;i++){ const c=L.genBarcode([...existing,...codes]); codes.add(c); }
ok(codes.size===500 && ![...codes].includes('890000000001'), 'genBarcode 500 unique, no clash');

/* Real .xlsx generation with bundled SheetJS, then re-read */
const XLSX=require(path.join(__dirname,'libs','xlsx.full.min.js'));
if(XLSX.set_fs) XLSX.set_fs(fs);
const wb=XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(rows.summary),'Summary');
XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(rows.bills),'Bills');
XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(rows.items),'Saman Bika');
const b64=XLSX.write(wb,{bookType:'xlsx',type:'base64'});
const out=path.join(__dirname,'build','test-report.xlsx');
fs.mkdirSync(path.dirname(out),{recursive:true});
fs.writeFileSync(out,Buffer.from(b64,'base64'));
const wb2=XLSX.read(fs.readFileSync(out),{type:'buffer'});
ok(JSON.stringify(wb2.SheetNames)===JSON.stringify(['Summary','Bills','Saman Bika']),
   'xlsx sheets: '+wb2.SheetNames.join(','));
const billsSheet=XLSX.utils.sheet_to_json(wb2.Sheets['Bills'],{header:1});
ok(billsSheet[1][0]==='SB-0003' && billsSheet[2][8]===200, 'xlsx bill data round-trip');
console.log('xlsx test file bytes:', fs.statSync(out).size);

/* QR lib (label + UPI) */
global.window=global;
(0,eval)(fs.readFileSync(path.join(__dirname,'libs','qrcode.min.js'),'utf8'));
(0,eval)(fs.readFileSync(path.join(__dirname,'libs','qrcode_UTF8.js'),'utf8'));
let qr=qrcode(0,'M'); qr.addData('upi://pay?pa=test@okbank&pn=Dukan&am=250.00&cu=INR'); qr.make();
ok(qr.getModuleCount()>21, 'UPI QR generated, modules='+qr.getModuleCount());

/* ----- v1.1: customer profiles ----- */
ok(L.normMobile('+91 98765 43210')==='9876543210', 'normMobile +91 hataya');
ok(L.normMobile('09876543210')==='9876543210', 'normMobile 0 hataya');
let db2={bills:[
  {id:'b1',no:'SB-0001',dateISO:'2026-12-20T10:00:00',status:'saved',
   customer:{name:'Ramesh Kumar',mobile:'9876543210'},
   lines:[{name:'Namak',price:30,qty:2},{name:'Atta',price:250,qty:1}],
   subtotal:310,gstTotal:0,discount:10,total:300,payments:{cash:300,online:0,udhar:0}},
  {id:'b2',no:'SB-0002',dateISO:'2026-12-27T10:00:00',status:'saved',
   customer:{name:'Ramesh',mobile:'+91 98765 43210'},
   lines:[{name:'Cheeni',price:45,qty:2},{name:'Chai Patti',price:120,qty:1}],
   subtotal:210,gstTotal:0,discount:0,total:210,payments:{cash:60,online:50,udhar:100},
   signature:'data:image/jpeg;base64,/9j/4AAQSkZJRg=='},
  {id:'b3',no:'SB-0003',dateISO:'2026-12-28T10:00:00',status:'cancelled',
   customer:{name:'Ramesh',mobile:'9876543210'},lines:[{name:'X',price:999,qty:1}],
   subtotal:999,gstTotal:0,discount:0,total:999,payments:{cash:0,online:0,udhar:999}},
  {id:'b4',no:'SB-0004',dateISO:'2026-12-28T11:00:00',status:'saved',
   customer:{name:'',mobile:''},lines:[{name:'Namak',price:30,qty:1}],
   subtotal:30,gstTotal:0,discount:0,total:30,payments:{cash:30,online:0,udhar:0}}
 ],
 udharPayments:[{customerKey:'m:9876543210',name:'Ramesh',mobile:'9876543210',amount:40,mode:'cash',dateISO:'2026-12-28T12:00:00'}],
 customers:[]};
let profs=L.customerProfiles(db2);
ok(profs.length===1, 'customerProfiles: ek hi profile (bina naam/mobile wala bill chhoda)');
let rp=profs[0];
ok(rp.visits===2 && rp.totalSpent===510, 'profile visits=2 total=510 (cancelled nahi gina)');
ok(rp.udharPending===60, 'profile udhar baki=60 (100-40)');
ok(rp.name==='Ramesh' && rp.mobile==='9876543210', 'profile naam/mobile latest wala');
ok(rp.lastItems.join(',')==='Cheeni,Chai Patti', 'profile last items: '+rp.lastItems.join(','));
ok(rp.bills[0].no==='SB-0002', 'profile history naye bill se shuru');
let found=L.findCustomerByMobile(db2,'09876543210');
ok(found && found.visits===2, 'findCustomerByMobile 0 wale number se mila');
ok(L.findCustomerByMobile(db2,'1112223334')===null, 'naya mobile = null (nayi profile banegi)');
ok(L.findCustomerByMobile(db2,'98765')===null, 'aadha number = null');
L.syncCustomers(db2);
ok(db2.customers.length===1 && db2.customers[0].key==='m:9876543210' &&
   db2.customers[0].name==='Ramesh', 'syncCustomers registry bana (migration)');
/* sign bill object me save/load (JSON round-trip = localStorage) */
let round=JSON.parse(JSON.stringify(db2));
ok(round.bills[1].signature.indexOf('data:image/jpeg')===0, 'signature bill me save/load round-trip');
ok(typeof L.DEFAULT_TERMS==='string' && L.DEFAULT_TERMS.indexOf('exchange')>0 &&
   L.DEFAULT_TERMS.indexOf('Udhar')>0, 'default terms maujood');
ok(L.pdfText('Total ₹500 — “bill”')==='Total Rs.500 - "bill"', 'pdfText rupee/quotes saaf');
ok(L.pdfMoney(1250)==='Rs.1,250', 'pdfMoney format');

/* ----- v1.1: asli PDF banao aur padho ----- */
const {jsPDF}=require(path.join(__dirname,'libs','jspdf.umd.min.js'));
const settings={shopName:'Gaurav General Store',owner:'Gaurav',mobile:'9998887776',
  address:'Main Road, Rewa',terms:L.DEFAULT_TERMS,signature:'',qrImage:''};
/* chhoti si asli JPEG (1x1 safed) signature ki jagah */
const tinyJpeg='data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AvwH/2Q==';
const doc=new jsPDF({unit:'mm',format:'a4'});
L.buildBillPdf(doc,settings,db2.bills[1],{signature:tinyJpeg});
const pdfBuf=Buffer.from(doc.output('arraybuffer'));
fs.writeFileSync(path.join(__dirname,'build','test-bill.pdf'),pdfBuf);
ok(pdfBuf.slice(0,5).toString()==='%PDF-', 'PDF header %PDF- hai, bytes='+pdfBuf.length);
const pdfStr=pdfBuf.toString('latin1');
ok(pdfStr.includes('SB-0002'), 'PDF me bill number hai');
ok(pdfStr.includes('Rs.210'), 'PDF me total Rs.210 hai');
ok(pdfStr.includes('Gaurav General Store'), 'PDF me dukan ka naam hai');
ok(pdfStr.includes('Terms & Policy'), 'PDF me terms heading hai');
ok(pdfStr.includes('Cheeni') && pdfStr.includes('Chai Patti'), 'PDF me saman ke naam hain');
ok(pdfStr.includes('Udhar: Rs.100'), 'PDF me payment split hai');
ok(pdfStr.includes('/DCTDecode'), 'PDF me signature JPEG embed hua');

console.log('\nALL '+n+' TESTS PASSED');

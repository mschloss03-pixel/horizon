// ===== Treasury stress test: pure math on window (tests call these), panel wiring below. Reads only COMPASS_DATA. Moved here from index.html; used by club.html. =====
// LTV = loan / (btc * price). Liquidation / margin-call price = loan / (btc * LTV threshold).
// Carry = loan * rate + preferred * dividend. Reserve months = reserve / (carry / 12).
window.stressCalc=function(i){
  var btc=+i.btc||0, price=+i.price||0, rate=(+i.ratePct||0)/100, mc=(+i.mcLtvPct||0)/100, liq=(+i.liqLtvPct||0)/100;
  var pref=+i.pref||0, div=(+i.divPct||0)/100, cash=+i.cash||0;
  var loan=(i.mode==='ltv')?(+i.targetLtvPct||0)/100*btc*price:(+i.loan||0);
  var value=btc*price, ltv=value>0?loan/value:0;
  var mcPrice=(loan>0&&btc>0&&mc>0)?loan/(btc*mc):null, liqPrice=(loan>0&&btc>0&&liq>0)?loan/(btc*liq):null;
  var dd=function(p){return (p!=null&&price>0)?Math.max(0,1-p/price):null};
  var interest=loan*rate, dividends=pref*div, carry=interest+dividends;
  var scen=[0.3,0.5,0.7,0.8].map(function(d){
    var p=price*(1-d), l=(btc*p>0)?loan/(btc*p):(loan>0?Infinity:0);
    var status=(liq>0&&l>=liq)?'liquidated':((mc>0&&l>=mc)?'margin call':'ok');
    var need=(loan>0&&mc>0&&p>0)?Math.max(0,loan/(mc*p)-btc):0;
    return {drop:d,price:p,ltv:l,status:status,btcNeeded:need};
  });
  return {loan:loan,ltv:ltv,value:value,mcPrice:mcPrice,liqPrice:liqPrice,mcDrawdown:dd(mcPrice),liqDrawdown:dd(liqPrice),
    interest:interest,dividends:dividends,carry:carry,carryBtc:price>0?carry/price:null,
    reserveMonths:carry>0?cash/(carry/12):null,scenarios:scen};
};
// Share of days the close was >= threshold below its running all-time high (the high up to that day),
// longest consecutive run of such days, and the worst drawdown on record. prices: daily closes, oldest first.
// startIndex (optional): only days at index >= startIndex are counted; the running high still covers the full
// history before it (the peak is NOT reset at the window start). Omitted = whole series.
window.drawdownStats=function(prices,threshold,startIndex){
  var peak=-Infinity,days=0,run=0,longest=0,worst=0,n=0,from=startIndex>0?startIndex:0;
  for(var k=0;k<prices.length;k++){
    var p=prices[k]; if(!(p>0)) continue;
    if(p>peak) peak=p;
    if(k<from) continue;
    n++;
    var d=1-p/peak; if(d>worst) worst=d;
    if(threshold!=null&&d>=threshold-1e-12){days++;run++;if(run>longest) longest=run}else run=0;
  }
  return {n:n,days:days,share:n?days/n:0,longestDays:longest,longestYears:longest/365.25,maxDrawdown:worst};
};
window.initStress=function(D){
  var $=function(id){return document.getElementById(id)}, KEY='tn.stress';
  var H=D.history||{}, prices=H.price||[], dates=H.dates||[];
  var latest=(D.signal&&D.signal.price)||0;
  var DEF={btc:10,price:Math.round(latest)||60000,mode:'usd',loan:250000,targetLtv:40,rate:12,mc:65,liq:80,pref:100000,div:10,cash:50000,since:'2017',priceSet:false};
  var st=JSON.parse(JSON.stringify(DEF));
  try{var sv=JSON.parse(localStorage.getItem(KEY)||'null'); if(sv&&typeof sv==='object') for(var k in DEF){ var v=sv[k]; if(v==null||typeof v!==typeof DEF[k]) continue;
      if(typeof v==='number'&&!(isFinite(v)&&v>=0)) continue; if(k==='mode'&&v!=='usd'&&v!=='ltv') continue; if(k==='since'&&v!=='all'&&v!=='2017'&&v!=='2020') continue;
      if(k==='price'&&!sv.priceSet) continue; st[k]=v }}catch(e){}
  var F={stBtc:'btc',stPrice:'price',stLoan:'loan',stRate:'rate',stMc:'mc',stLiq:'liq',stPref:'pref',stDiv:'div',stCash:'cash'};
  function num(id){var v=parseFloat($(id).value);return isFinite(v)&&v>=0?v:0}
  function usd(x){return x==null||!isFinite(x)?'n/a':'$'+Math.round(x).toLocaleString('en-US')}
  function pct(x,d){return x==null||!isFinite(x)?'n/a':(x*100).toFixed(d==null?0:d)+'%'}
  function yrs(d){return (d/365.25).toFixed(1)+' years'}
  function esc(t){return String(t).replace(/[&<>]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;'}[c]})}
  function fill(){
    for(var id in F) $(id).value=(id==='stLoan'&&st.mode==='ltv')?st.targetLtv:st[F[id]];
    $('stMode').value=st.mode; $('stSince').value=st.since; $('stLoanLbl').textContent=st.mode==='ltv'?'Target LTV %':'Loan amount (USD)';
  }
  function read(){
    st.mode=$('stMode').value;
    for(var id in F){ if(id==='stPrice'&&!st.priceSet) continue; if(id==='stLoan'){ if(st.mode==='ltv') st.targetLtv=num(id); else st.loan=num(id) } else st[F[id]]=num(id) }
    try{localStorage.setItem(KEY,JSON.stringify(st))}catch(e){}
  }
  function row(cells,tag){return '<tr>'+cells.map(function(c){return '<'+(tag||'td')+(c&&c.cls?' class="'+c.cls+'"':'')+'>'+esc(c&&c.t!=null?c.t:c)+'</'+(tag||'td')+'>'}).join('')+'</tr>'}
  function render(){
    var r=window.stressCalc({btc:st.btc,price:st.price,mode:st.mode,loan:st.loan,targetLtvPct:st.targetLtv,ratePct:st.rate,
      mcLtvPct:st.mc,liqLtvPct:st.liq,pref:st.pref,divPct:st.div,cash:st.cash});
    var start=0;
    if(st.since!=='all'){ start=dates.length; for(var q=0;q<dates.length;q++){ if(dates[q]>=st.since+'-01-01'){start=q;break} } }
    var hs=function(dd){return dd==null||dd<=0?null:window.drawdownStats(prices,dd,start)};
    var hl=hs(r.liqDrawdown), hm=hs(r.mcDrawdown), worst=window.drawdownStats(prices,1,start);
    var first=dates.length?dates[0].slice(0,4):'', since=(st.since!=='all'&&first<=st.since)?st.since:first;
    $('stSinceLbl').textContent=since;
    var sum;
    if(!(st.price>0)||!(st.btc>0)) sum='Enter BTC held and a price to run the stress test.';
    else if(r.liqPrice==null) sum='No loan, so no liquidation price. Enter a loan to see where the structure breaks.';
    else if(r.liqDrawdown<=0) sum='Already past the liquidation LTV at this price.';
    else sum='Liquidation needs a '+pct(r.liqDrawdown)+' drop (to '+usd(r.liqPrice)+'). BTC has been ≥'+pct(r.liqDrawdown)+' below its prior high on '+pct(hl.share)+' of days since '+since+', for up to '+yrs(hl.longestDays)+'.';
    if(st.mc>=st.liq) sum+=' Check inputs: the margin-call LTV should be below the liquidation LTV.';
    $('stSummary').textContent=sum;
    var kv=[['Loan',usd(r.loan)],['Current LTV',pct(r.ltv,1)],
      ['Margin-call price',usd(r.mcPrice)+(r.mcDrawdown!=null?' (−'+pct(r.mcDrawdown)+')':'')],
      ['Liquidation price',usd(r.liqPrice)+(r.liqDrawdown!=null?' (−'+pct(r.liqDrawdown)+')':'')],
      ['Annual carry',usd(r.carry)+'/yr'],['Carry in BTC',r.carryBtc==null?'n/a':r.carryBtc.toFixed(3)+' BTC/yr'],
      ['Reserve covers',r.reserveMonths==null?'n/a (no carry)':r.reserveMonths.toFixed(1)+' months']];
    $('stKv').innerHTML=kv.map(function(x){return '<div>'+esc(x[0])+'<b>'+esc(x[1])+'</b></div>'}).join('');
    var cls={'ok':'s-ok','margin call':'s-mc','liquidated':'s-liq'};
    $('stScen').innerHTML=row(['Drop','LTV','Status','BTC to restore'],'th')+r.scenarios.map(function(s){
      return row(['−'+pct(s.drop),isFinite(s.ltv)?pct(s.ltv):'n/a',{t:s.status,cls:cls[s.status]},s.status==='liquidated'?'–':(s.btcNeeded>0?s.btcNeeded.toFixed(2):'0')])}).join('');
    function hrow(label,dd,h){return h?row([label+' (−'+pct(dd)+')',pct(h.share,1)+' of days',yrs(h.longestDays)]):row([label,'n/a','n/a'])}
    $('stHist').innerHTML=row(['Threshold','Days below','Longest'],'th')+hrow('Margin call',r.mcDrawdown,hm)+hrow('Liquidation',r.liqDrawdown,hl)+
      row(['Worst drawdown since '+since,{t:pct(worst.maxDrawdown,1)},''])+'';
  }
  fill(); render();
  $('stSince').onchange=function(){ st.since=$('stSince').value; try{localStorage.setItem(KEY,JSON.stringify(st))}catch(x){} render(); };
  $('stIn').oninput=function(e){ if(e.target.id==='stMode'){ st.mode=$('stMode').value; try{localStorage.setItem(KEY,JSON.stringify(st))}catch(x){} fill(); } else{ if(e.target.id==='stPrice') st.priceSet=true; read(); } render(); };
};
// Sign-out: wipe the panel's outputs and inputs from the DOM (saved inputs stay in localStorage 'tn.stress').
window.clearStress=function(){
  ['stSummary','stKv','stScen','stHist','stSinceLbl'].forEach(function(id){var e=document.getElementById(id); if(e) e.innerHTML=''});
  ['stBtc','stPrice','stLoan','stRate','stMc','stLiq','stPref','stDiv','stCash'].forEach(function(id){var e=document.getElementById(id); if(e) e.value=''});
};

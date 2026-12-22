// Optional UI regression suite. Requires Node.js and Playwright with Chromium.
// All data and host actions are local fixtures. No real workbench is started.
const {strict: assert} = require('node:assert');
const {join} = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');

async function testDashboard(page) {
  await page.goto(pathToFileURL(join(__dirname, '../web_assets/index.html')).href);
  return page.evaluate(() => {
    window.pywebview = {api: {action: async () => true}};
    const now = Date.now() / 1000;
    const days = Array.from({length: 7}, (_, i) => {
      const values = i === 0 ? [999995,1,1,1,1,1] : i === 1 ? [1,1,1,1,1,1] : [125,50];
      const total = values.reduce((a,b) => a+b, 0);
      const models = values.map((tokens,j) => ({name:'Model '+j, tokens, source:'Codex'}));
      return {day:'2026-12-'+String(14-i).padStart(2,'0'), total, codex:total, models};
    });
    const quota = (remaining,error='') => ({
      updated:'10:30:00', updated_ts:now, error, meters:[{label:'5 小时',remaining,limited:false}]
    });
    const server = (id, warn) => ({
      id, name:warn?'第二台服务器':'第一台服务器', online:true, login_warning:warn,
      health:warn?'warn':'ok', state:warn?'会话正常 · 登录异常':'连接正常',
      available:'可用 32 GB', available_gb:warn?64:32, cpu:'CPU 4%', memory:'内存 8%',
      history:[], occupancy:{status:'idle',label:'空闲',short:'空闲'}
    });
    const data = {
      prefs:{server:'a',tokenView:'model'}, mode:'main', time:'12:00:00',
      tokens:{total:days[0].total, days, models:days[0].models, sources:{Codex:days[0].total}, complete:true},
      quotas:{codex:quota(4,'更新失败'),opencode:quota(72),antigravity:quota(96)},
      errors:{codex:'更新失败'}, sections:{tokens:{},quotas:{},ssh:{badge:'2/2 在线 · 1 台登录异常'}},
      balance:{balances:[]}, ssh:[server('a',false),server('b',true)]
    };
    render(data);
    const checks = {
      online:$('#online').textContent==='2/2' && $('#ssh-sub').textContent.includes('登录异常'),
      recommendation:$('.ssh-reco').textContent.includes('第一台'),
      current:$('#lowest').textContent==='72%' && $('#lowest-sub').textContent.includes('上次 4%'),
      chart:document.querySelectorAll('#body-trend .trend-column').length===7,
      tiny:!!$('#body-trend .trace-usage') && $('#body-trend .trace-usage .trend-fill').getBoundingClientRect().height<1,
      peak:$('#body-trend .is-today .trend-fill').style.height==='100%',
      fits:document.documentElement.scrollWidth<=innerWidth
    };
    jumpToKpi('ssh');
    checks.jump=!!$('.server[data-id="b"]') && prefs.server==='a';
    restoreServerButton.click();
    checks.restore=!!$('.server[data-id="a"]') && !$('.server[data-id="b"]');
    showHistory();
    checks.historyModel=document.querySelectorAll('#modal .model-trend .trend-column').length===7;
    const table=$('#modal .table-scroll');
    table.scrollLeft=60;
    const left=table.scrollLeft;
    $('#modal [data-history-view=model]').focus();
    const next=structuredClone(data);
    next.tokens.days[0].models[0].tokens+=1000000;
    next.tokens.days[0].codex+=1000000;
    next.tokens.days[0].total+=1000000;
    next.tokens.total+=1000000;
    next.tokens.sources.Codex+=1000000;
    render(next);
    checks.refresh=$('#modal .history-table tr:nth-child(2) td:nth-child(3)').textContent===format(1999995);
    checks.position=$('#modal .table-scroll').scrollLeft===left && document.activeElement.dataset.historyView==='model';
    $('#modal [data-history-view=agent]').click();
    checks.agent=document.querySelectorAll('#modal .trend-column').length===7 &&
      $('#modal .history-table tr:nth-child(2) td:nth-child(3)').textContent===format(2000000);
    $('#modal').close();
    checks.edges=['nw','sw','ne','se','w','e','n','s'].every(edge=>$('.edge.'+edge).offsetWidth>0);
    checks.noFalseAlarm=computeWangMood(next).mood!=='alert';
    const offline=structuredClone(next);
    offline.balance={available:false,updated_ts:now-7200,balances:[{currency:'CNY',total:'0.00'}]};
    for(const q of Object.values(offline.quotas))q.updated_ts=now-7200;
    offline.quotas.codex.meters[0].limited=true;
    offline.quotas.codex.meters[0].pace={level:'danger',label:'已达上限'};
    render(offline);
    const mood=computeWangMood(offline);
    checks.noStaleAlert=mood.mood==='warn' && computeBallPill(offline,mood).tone==='warn';
    checks.old=$('#lowest').textContent.includes('上次') && !$('.quota-pace') &&
      $('[data-provider=deepseek]').textContent.includes('上次余额');
    const login=structuredClone(next);
    login.quotas.codex={error:'Codex 登录已失效，请用 ChatGPT 重新登录 Codex 后重试。',login_required:true,meters:[]};
    render(login);
    const codex=$('[data-provider=codex]');
    checks.auth=codex.textContent.includes('需重新登录') && !!codex.querySelector('button') &&
      !codex.querySelector('.quota-meter') && $('#lowest').textContent==='72%';
    login.quotas.codex=quota(15);
    delete login.errors.codex;
    render(login);
    checks.recovered=computeWangMood(login).mood==='alert' && $('#lowest').textContent==='15%' &&
      !$('[data-provider=codex] .error');
    offline.mode='float';
    render(offline);
    applyShadeUI(true);
    const ball=$('#float-ball');
    ball.focus();
    render(offline);
    checks.focus=document.activeElement===ball && ball.isConnected;
    checks.compact=ball.offsetWidth>0 && ball.getBoundingClientRect().right<=innerWidth &&
      !$('#frame').offsetWidth && !$('.edge.e').offsetWidth;
    applyShadeUI(false);
    renderPlatterDetailCard('quotas',offline,true);
    checks.platter=$('#orbital-platter').offsetWidth>0 && !ball.offsetWidth &&
      $('#platter-card').textContent.includes('上次数据') && !$('#platter-card').textContent.includes('最低 4%');
    renderPlatterDetailCard('quotas',login,true);
    checks.platterLive=$('#platter-card').textContent.includes('最低 15%');
    return checks;
  });
}

(async()=>{
  const browser = await chromium.launch({headless:true, executablePath:process.env.CHROMIUM_PATH||undefined});
  try {
    for(const width of [350,385,680,860]){
      const page=await browser.newPage({viewport:{width,height:760},offline:true,reducedMotion:'reduce'});
      const errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      const checks=await testDashboard(page);
      assert.deepEqual(errors,[]);
      assert.deepEqual(Object.keys(checks).filter(key=>!checks[key]),[], 'UI checks at '+width+'px: '+JSON.stringify(checks));
      console.log(width+'px passed '+Object.keys(checks).length+' checks');
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});

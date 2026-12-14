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
    next.mode='float';
    for(const q of Object.values(next.quotas))q.updated_ts=now-7200;
    render(next);
    applyShadeUI(true);
    const chip=$('.shade-chip');
    chip.focus();
    render(next);
    checks.old=chip.textContent.includes('上次') && $('#lowest').textContent.includes('上次');
    checks.focus=document.activeElement===chip && chip.isConnected;
    checks.compact=[...document.querySelectorAll('.shade-chip')].every(n=>n.scrollWidth<=n.clientWidth+1);
    checks.edges=['nw','sw','ne','se','w','e'].every(edge=>$('.edge.'+edge).offsetWidth>0);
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

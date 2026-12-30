import proxy_test_guard  # noqa: F401
import unittest
import tempfile
from pathlib import Path
from unittest.mock import MagicMock,patch
from headless_backend import HeadlessService,history_for_display
from web_dashboard import Bridge,load_prefs,window_size


class WebBridgeTests(unittest.TestCase):
    def test_resize_minimum_keeps_opposite_corner_fixed(self):
        from web_native import gesture_rect
        self.assertEqual(gesture_rect((100,100,560,820),999,999,'nw'),(210,560,560,820))
        self.assertEqual(gesture_rect((100,100,560,820),-999,-999,'se'),(100,100,450,360))

    def test_drag_uses_desktop_coordinates_and_preserves_size(self):
        from web_native import gesture_rect
        self.assertEqual(gesture_rect((100,100,560,820),-500,25,None),(-400,125,60,845))

    def test_direct_gesture_message_accepts_only_valid_recent_input(self):
        import json
        from web_native import decode_gesture_message,GESTURE_NODE
        def message(**changes):
            data={'event':{'type':'agentglass-gesture'},'nodeId':GESTURE_NODE,
                  'edge':'nw','x':12,'y':24,'at':5000}
            data.update(changes)
            return json.dumps(['pywebviewEventHandler',json.dumps(data),''])
        self.assertEqual(decode_gesture_message(message(),now=5100),('nw',{'x':12,'y':24}))
        self.assertEqual(decode_gesture_message(message(edge=None),now=5100),(None,{'x':12,'y':24}))
        for raw in (message(edge='invalid'),message(x=-1),message(y=True),
                    message(x=float('nan')),message(at=1),message(nodeId='different'),
                    'invalid json'):
            self.assertIsNone(decode_gesture_message(raw,now=5100))

    def test_ssh_history_preserves_time_and_does_not_plot_failed_checks_as_zero(self):
        samples=[[i,'ok',float(i)] for i in range(25)]
        samples[-3]=[22,'down',0]
        samples[-2]=[23,'degraded',12.5]  # session works while a fresh login fails
        samples[-1]=[24,'degraded',0]
        result=history_for_display(samples)
        self.assertEqual(len(result),20)
        self.assertEqual(result[0],{'time':5,'ms':5.0})
        self.assertEqual([x['ms'] for x in result[-3:]],[None,12.5,None])
        self.assertEqual(history_for_display([[float('nan'),'ok',1],['bad','ok',1],[10**400,'ok',1]]),[])
        self.assertIsNone(history_for_display([[1,'ok',10**400]])[0]['ms'])

    def test_proxy_commands_are_rejected_at_both_bridges(self):
        svc=HeadlessService(start_collectors=False,configure_config=False,readers={})
        backend=MagicMock();bridge=Bridge(backend)
        try:
            for command in ('exec','read_file','set_system_proxy','get_config','proxy_toggle','probe','client_paths'):
                with self.subTest(command=command):
                    with self.assertRaises(ValueError):svc.dispatch(command,{})
                    with self.assertRaises(ValueError):bridge.action(command,{})
            backend.call.assert_not_called()
        finally:
            svc.close()

    def test_html_host_cannot_expose_arbitrary_backend_commands(self):
        backend=MagicMock();bridge=Bridge(backend)
        with self.assertRaises(ValueError):bridge.action('read_file',{'path':'secret'})
        backend.call.assert_not_called()

    def test_ui_preferences_cannot_write_account_configuration(self):
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/'web-ui.json'
            with patch('web_dashboard.PREFS',path),patch('web_dashboard.DATA',Path(temp)):
                backend=MagicMock();backend.call.return_value={};bridge=Bridge(backend)
                bridge.action('prefs',{'theme':'light','api_key':'DO_NOT_STORE','password':'DO_NOT_STORE'})
                self.assertNotIn('DO_NOT_STORE',path.read_text())
                self.assertEqual(bridge.snapshot()['prefs']['theme'],'light')

    def test_unknown_persisted_fields_do_not_cross_the_bridge(self):
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/'web-ui.json';path.write_text('{"theme":"light","password":"private"}')
            with patch('web_dashboard.PREFS',path):
                self.assertEqual(load_prefs()['theme'],'light')
                self.assertNotIn('password',load_prefs())

    def test_snapshot_only_exports_display_fields(self):
        svc=HeadlessService(start_collectors=False,configure_config=False,readers={})
        try:
            svc.secret='NEVER_EXPORT'
            result=svc.snapshot()
            self.assertNotIn('NEVER_EXPORT',str(result))
            self.assertNotIn('secret',result)
            self.assertNotIn('proxy',result)
        finally:
            svc.close()

    def test_agent_totals_separate_zcode_and_opencode_without_double_counting(self):
        from datetime import date
        from token_stats import DayTokens,DailyTokenStats
        day=DayTokens(date.today(),codex=10,workbuddy=20,opencode=100,deepseek=30,harness=40,antigravity=50,zcode=60)
        tokens=DailyTokenStats((day,),True,True,harness_available=True,workbuddy_available=True,antigravity_available=True)
        svc=HeadlessService(start_collectors=False,configure_config=False,readers={})
        try:
            svc.results['tokens']=tokens
            result=svc.snapshot()['tokens']
            self.assertEqual(result['sources']['ZCode'],60)
            self.assertEqual(result['sources']['OpenCode'],70)
            self.assertEqual(sum(result['sources'].values()),day.total)
            self.assertEqual(result['days'][0]['opencode'],70)
            self.assertEqual(result['days'][0]['zcode'],60)
        finally:
            svc.close()

    def test_visibility_command_requires_a_bool_and_updates_cadence(self):
        svc=HeadlessService(start_collectors=False,configure_config=False,readers={})
        try:
            svc.dispatch('visibility',{'visible':False})
            self.assertTrue(svc._background_polling)
            svc.dispatch('visibility',{'visible':True})
            self.assertFalse(svc._background_polling)
            for value in ('false',1,0,None):
                with self.subTest(value=value):
                    with self.assertRaises(ValueError):svc.dispatch('visibility',{'visible':value})
        finally:
            svc.close()

    def test_hide_tells_the_collector_to_downgrade_its_cadence(self):
        backend=MagicMock();bridge=Bridge(backend);bridge._window=MagicMock()
        self.assertTrue(bridge.action('hide',{}))
        bridge._window.hide.assert_called_once()
        backend.call.assert_called_once_with('visibility',{'visible':False},timeout=3)
        self.assertFalse(bridge._visible)

    def test_tray_show_restores_foreground_and_survives_a_dead_backend(self):
        backend=MagicMock();bridge=Bridge(backend);bridge._window=MagicMock()
        backend.call.side_effect=OSError('采集后台已退出')
        bridge.set_visible(True)
        bridge._window.show.assert_called_once()
        self.assertTrue(bridge._visible)


class WebPreferencesTests(unittest.TestCase):
    def test_token_view_is_saved_and_invalid_values_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/'web-ui.json'
            with patch('web_dashboard.PREFS',path),patch('web_dashboard.DATA',Path(temp)):
                bridge=Bridge(MagicMock());bridge.action('prefs',{'tokenView':'agent'})
                self.assertEqual(load_prefs()['tokenView'],'agent')
                with self.assertRaises(ValueError):bridge.action('prefs',{'tokenView':'other'})
                path.write_text('{"tokenView":"day"}');self.assertEqual(load_prefs()['tokenView'],'agent')
                path.write_text('{"tokenView":"other"}')
                self.assertNotIn('tokenView',load_prefs())
    def test_compact_and_detail_heights_are_persisted_and_validated(self):
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/'web-ui.json'
            path.write_text('{"detailHeight":860,"compactHeight":400,"opacity":70}')
            with patch('web_dashboard.PREFS',path):
                prefs=load_prefs()
            self.assertEqual((prefs['detailHeight'],prefs['compactHeight'],prefs['opacity']),(860,400,70))
            path.write_text('{"detailHeight":-1,"compactHeight":true,"opacity":101}')
            with patch('web_dashboard.PREFS',path):
                prefs=load_prefs()
            for key in ('detailHeight','compactHeight','opacity'):
                self.assertNotIn(key,prefs)

    def test_malformed_types_fall_back_to_defaults(self):
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/'web-ui.json'
            path.write_text('{"theme":5,"expanded":"codex","compact":"yes",'
                            '"geometry":7,"server":3,"opacity":"half"}')
            with patch('web_dashboard.PREFS',path):
                prefs=load_prefs()
        self.assertEqual(prefs['theme'],'dark')
        self.assertEqual(prefs['expanded'],{'codex':True})
        for key in ('compact','geometry','server','opacity'):
            self.assertNotIn(key,prefs)

    def test_non_boolean_fold_values_are_dropped(self):
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/'web-ui.json'
            path.write_text('{"expanded":{"codex":true,"proxy":"open"}}')
            with patch('web_dashboard.PREFS',path):
                prefs=load_prefs()
        self.assertEqual(prefs['expanded'],{'codex':True})

    def test_bad_geometry_is_clamped_instead_of_aborting_startup(self):
        self.assertEqual(window_size(7),(460,720))
        self.assertEqual(window_size({'width':'460px','height':None}),(460,720))
        self.assertEqual(window_size({'width':9999,'height':100}),(1000,260))
        self.assertEqual(window_size({'width':420,'height':640}),(420,640))


class WebBackendLifecycleTests(unittest.TestCase):
    def _start(self,parent,process):
        import web_rpc
        child=MagicMock();child.fileno.return_value=99
        with patch.object(web_rpc,'Pipe',return_value=(parent,child)), \
             patch.object(web_rpc.subprocess,'Popen',return_value=process), \
             patch.object(web_rpc.os,'set_handle_inheritable'):
            return web_rpc.Backend()

    def test_startup_timeout_reaps_the_child_and_closes_the_pipe(self):
        parent=MagicMock();parent.poll.return_value=False
        process=MagicMock();process.poll.return_value=None
        with self.assertRaisesRegex(OSError,'启动超时'):
            self._start(parent,process)
        process.terminate.assert_called_once()
        parent.close.assert_called_once()

    def test_crash_before_handshake_reaps_the_child(self):
        parent=MagicMock();parent.poll.return_value=True
        parent.recv_bytes.side_effect=EOFError
        process=MagicMock();process.poll.return_value=None
        with self.assertRaises(EOFError):
            self._start(parent,process)
        process.terminate.assert_called_once()
        parent.close.assert_called_once()

    def test_json_pipe_framing_avoids_pickle(self):
        from multiprocessing import Pipe
        from web_rpc import send_json,recv_json
        a,b=Pipe(duplex=True)
        try:
            send_json(a,{'id':1,'command':'snapshot','args':{'ok':True,'text':'中文'}})
            raw=b.recv_bytes()
            self.assertTrue(raw.startswith(b'{'))
            a.send_bytes(raw)
            decoded=recv_json(b)
            self.assertEqual(decoded['args']['text'],'中文')
        finally:
            a.close();b.close()


class GuiOptimizationTests(unittest.TestCase):
    def test_opacity_command_validates_and_persists(self):
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/'web-ui.json'
            with patch('web_dashboard.PREFS',path),patch('web_dashboard.DATA',Path(temp)):
                bridge=Bridge(MagicMock())
                bridge._window=MagicMock()
                self.assertTrue(bridge.action('opacity',{'value':65,'commit':False}))
                bridge._window._set_opacity.assert_called_with(65)
                self.assertFalse(path.exists())
                self.assertTrue(bridge.action('opacity',{'value':40,'commit':True}))
                bridge._window._set_opacity.assert_called_with(40)
                self.assertEqual(load_prefs()['opacity'],40)
                for bad in ({'value':-1},{'value':101},{'value':True},{'value':'50'},{'value':50,'commit':'yes'}):
                    with self.subTest(bad=bad):
                        with self.assertRaises(ValueError):bridge.action('opacity',bad)

    def test_set_visible_restores_zero_opacity(self):
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/'web-ui.json'
            with patch('web_dashboard.PREFS',path),patch('web_dashboard.DATA',Path(temp)):
                bridge=Bridge(MagicMock())
                bridge._window=MagicMock()
                bridge._prefs['opacity']=0
                bridge.set_visible(True)
                self.assertEqual(bridge._prefs['opacity'],100)
                self.assertEqual(load_prefs()['opacity'],100)
                bridge._window._set_opacity.assert_called_once_with(100)
                bridge._window.show.assert_called_once()

    def test_settings_and_ssh_edit_forward_theme_to_backend(self):
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/'web-ui.json'
            path.write_text('{"theme":"light"}')
            with patch('web_dashboard.PREFS',path):
                backend=MagicMock();bridge=Bridge(backend)
                bridge.action('settings',{'opacity':80})
                backend.call.assert_called_with('settings',{'opacity':80,'theme':'light'})
                bridge.action('ssh_edit',{'id':'new'})
                backend.call.assert_called_with('ssh_edit',{'id':'new','theme':'light'})

    def test_glass_mode_preference_validates_and_notifies_window(self):
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/'web-ui.json'
            with patch('web_dashboard.PREFS',path),patch('web_dashboard.DATA',Path(temp)):
                self.assertEqual(load_prefs()['glass'],'acrylic')
                bridge=Bridge(MagicMock())
                bridge._window=MagicMock()
                for mode in ('liquid','mica','solid','acrylic'):
                    self.assertTrue(bridge.action('prefs',{'glass':mode}))
                    self.assertEqual(load_prefs()['glass'],mode)
                    bridge._window._set_glass.assert_called_with(mode,'dark')
                with self.assertRaises(ValueError):bridge.action('prefs',{'glass':'frosted'})
                path.write_text('{"glass":"blur"}')
                self.assertEqual(load_prefs()['glass'],'acrylic')

    def test_snapshot_exports_antigravity_summary(self):
        from datetime import date
        from token_stats import DayTokens,DailyTokenStats
        day=DayTokens(date.today(),antigravity=420,models=(('Gemini 4','反重力',420),('gpt-5.4','Codex',100)))
        tokens=DailyTokenStats((day,),True,True,antigravity_available=True)
        svc=HeadlessService(start_collectors=False,configure_config=False,readers={})
        try:
            svc.results['tokens']=tokens
            snap=svc.snapshot()
            self.assertEqual(snap['antigravity']['today'],420)
            self.assertTrue(snap['antigravity']['available'])
            self.assertEqual(snap['antigravity']['models'],1)
        finally:
            svc.close()

    def test_popover_and_main_rect_geometry_helpers(self):
        from web_native import popover_rect,anchored_fit_rect,main_rect
        # Bottom taskbar: anchors bottom edge near taskbar
        x,y,w,h,anchor_b=popover_rect((0,0,1920,1032),(0,0,1920,1080),(1800,1055),420,450)
        self.assertTrue(anchor_b)
        self.assertEqual((w,h),(420,450))
        self.assertEqual(x,1920-420-10)
        self.assertEqual(y,1032-450-10)
        # Top taskbar: anchors top edge
        _,y_top,_,_,anchor_top=popover_rect((0,48,1920,1080),(0,0,1920,1080),(100,20),420,450)
        self.assertFalse(anchor_top)
        self.assertEqual(y_top,58)
        # Anchored bottom fit keeps bottom fixed
        nx,ny,nw,nh=anchored_fit_rect((100,500,520,950),520,(0,0,1920,1032),anchor_bottom=True)
        self.assertEqual((nw,nh),(420,520))
        self.assertEqual(ny+nh,950)
        # Main rect defaults to 860x620 centered and clamps cleanly on tiny screens
        mx,my,mw,mh=main_rect(None,(0,0,1920,1032),scale=1.0)
        self.assertEqual((mw,mh),(860,620))
        self.assertEqual((mx,my),((1920-860)//2,(1032-620)//2))
        _,_,cw,ch=main_rect(None,(0,0,800,520),scale=1.0)
        self.assertEqual((cw,ch),(784,504))
        # Oversized float width (> max_width) snaps back to slim default 385
        _,_,fw,fh=main_rect({'x':100,'y':100,'width':612,'height':720},(0,0,1920,1032),scale=1.0,default_size=(385,700),max_width=440)
        self.assertEqual((fw,fh),(385,720))
        # Tall user height (> 1000) clamps to available work height instead of snapping back to 620
        _,_,tw,th=main_rect({'x':100,'y':100,'width':860,'height':1180},(0,0,1920,1300),scale=1.0)
        self.assertEqual((tw,th),(860,1180))
        _,_,tw2,th2=main_rect({'x':100,'y':100,'width':860,'height':1800},(0,0,1920,1300),scale=1.0)
        self.assertEqual((tw2,th2),(860,1284))

    def test_window_mode_command_validates_and_persists(self):
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/'web-ui.json'
            with patch('web_dashboard.PREFS',path),patch('web_dashboard.DATA',Path(temp)):
                backend=MagicMock();backend.call.return_value={}
                bridge=Bridge(backend)
                bridge._window=MagicMock()
                self.assertEqual(bridge.action('set_mode',{'mode':'float','height':420}),{'mode':'float'})
                bridge._window._set_mode.assert_called_with('float',420)
                self.assertEqual(load_prefs()['windowMode'],'float')
                self.assertEqual(bridge.action('set_mode',{'mode':'popover','height':400}),{'mode':'popover'})
                self.assertEqual(bridge._mode,'popover')
                self.assertEqual(load_prefs()['windowMode'],'float')
                self.assertEqual(bridge.action('set_mode',{'mode':'main'}),{'mode':'main'})
                self.assertEqual(load_prefs()['windowMode'],'main')
                self.assertTrue(bridge.action('prefs',{'popoverTab':'quotas','popoverExpanded':{'quotas':True}}))
                self.assertEqual(load_prefs()['popoverTab'],'quotas')
                self.assertEqual(bridge.snapshot()['mode'],'main')
                for bad in ({'mode':'fullscreen'},{'mode':'float','extra':1},{'mode':'float','height':True},{'mode':'float','height':90}):
                    with self.subTest(bad=bad):
                        with self.assertRaises(ValueError):bridge.action('set_mode',bad)
                with self.assertRaises(ValueError):bridge.action('prefs',{'windowMode':'popover'})
                with self.assertRaises(ValueError):bridge.action('prefs',{'popoverTab':'routes'})

    def test_tray_click_controller_blocks_trailing_mouseclick_after_double_click(self):
        from web_native import TrayClickController
        ctrl=TrayClickController(blur_grace=0.55,double_click_guard=0.65)
        # First click queues single-click timer
        self.assertTrue(ctrl.should_queue_single_click(1.00))
        # Double-click arrives on second button press
        ctrl.on_double_click(1.14)
        # Trailing MouseClick when releasing second click must be ignored
        self.assertFalse(ctrl.should_queue_single_click(1.19))
        self.assertFalse(ctrl.should_open_popover_on_fire(1.40))
        # Later deliberate single-click works again
        self.assertTrue(ctrl.should_queue_single_click(2.00))
        self.assertTrue(ctrl.should_open_popover_on_fire(2.24))
        # Tray click right after blur-dismiss stays closed instead of reopening
        ctrl.note_blur(3.00)
        self.assertFalse(ctrl.should_open_popover_on_fire(3.25))
        self.assertTrue(ctrl.should_open_popover_on_fire(3.80))

    def test_floating_ball_geometry_and_prefs_persistence(self):
        from web_native import ball_rect,expand_from_ball_rect,expand_platter_rect,collapse_platter_rect,BALL_SIZE,PLATTER_SIZE
        # Default ball docks comfortably near bottom-right inside work area
        bx,by,bw,bh=ball_rect(None,(0,0,1920,1032),scale=1.0)
        self.assertEqual((bw,bh),(BALL_SIZE,BALL_SIZE))
        self.assertEqual((bx,by),(1920-BALL_SIZE-20,1032-BALL_SIZE-96))
        # Out-of-bounds saved ball position clamps cleanly inside work area
        cx,cy,cw,ch=ball_rect({'x':9999,'y':-50},(0,0,1920,1032),scale=1.0)
        self.assertEqual((cw,ch),(BALL_SIZE,BALL_SIZE))
        self.assertEqual((cx,cy),(1920-BALL_SIZE-10,10))
        # Expanding into circular radial platter centers on ball & clamps inside work area
        px,py,pw,ph=expand_platter_rect((500,400,BALL_SIZE,BALL_SIZE),(0,0,1920,1032),scale=1.0)
        self.assertEqual((pw,ph),(PLATTER_SIZE,PLATTER_SIZE))
        self.assertEqual((px+pw//2,py+ph//2),(500+BALL_SIZE//2,400+BALL_SIZE//2))
        ex,ey,ew,eh=expand_platter_rect((bx,by,bw,bh),(0,0,1920,1032),scale=1.0)
        self.assertEqual((ew,eh),(PLATTER_SIZE,PLATTER_SIZE))
        self.assertLessEqual(ex+ew,1920-8)
        self.assertLessEqual(ey+eh,1032-8)
        # Collapsing an unmoved platter restores exact docked ball position without drift
        rx,ry,rw,rh=collapse_platter_rect((ex,ey,ew,eh),{'x':bx,'y':by},(0,0,1920,1032),scale=1.0,moved=False)
        self.assertEqual((rx,ry,rw,rh),(bx,by,BALL_SIZE,BALL_SIZE))
        # Collapsing a dragged platter anchors ball right at the platter's new center
        mx,my,mw,mh=collapse_platter_rect((400,300,PLATTER_SIZE,PLATTER_SIZE),{'x':bx,'y':by},(0,0,1920,1032),scale=1.0,moved=True)
        self.assertEqual((mx,my,mw,mh),(400+(PLATTER_SIZE-BALL_SIZE)//2,300+(PLATTER_SIZE-BALL_SIZE)//2,BALL_SIZE,BALL_SIZE))
        # Legacy panel anchor helper still works cleanly
        px2,py2,pw2,ph2=expand_from_ball_rect((bx,by,bw,bh),(385,660),(0,0,1920,1032),margin=10)
        self.assertEqual((pw2,ph2),(385,660))
        self.assertEqual(px2+pw2,bx+bw)
        self.assertEqual(py2+ph2,by+bh)
        # Side hover detail card extends left when platter is on right half, preserving exact wheel x
        from web_native import platter_card_rect,PLATTER_CARD_EXT
        cx_l,cy_l,cw_l,ch_l,side_l=platter_card_rect((1400,300,PLATTER_SIZE,PLATTER_SIZE),(0,0,1920,1032),scale=1.0)
        self.assertEqual(side_l,'left')
        self.assertEqual((cw_l,ch_l),(PLATTER_SIZE+PLATTER_CARD_EXT,PLATTER_SIZE))
        self.assertEqual(cx_l+cw_l,1400+PLATTER_SIZE)
        # Side hover detail card extends right when platter is on left half, preserving exact wheel x
        cx_r,cy_r,cw_r,ch_r,side_r=platter_card_rect((40,300,PLATTER_SIZE,PLATTER_SIZE),(0,0,1920,1032),scale=1.0)
        self.assertEqual(side_r,'right')
        self.assertEqual((cx_r,cw_r),(40,PLATTER_SIZE+PLATTER_CARD_EXT))
        # floatBallPos validation + Bridge shaded sync
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/'web-ui.json'
            path.write_text('{"floatBallPos":{"x":120,"y":240}}')
            with patch('web_dashboard.PREFS',path),patch('web_dashboard.DATA',Path(temp)):
                self.assertEqual(load_prefs()['floatBallPos'],{'x':120,'y':240})
                path.write_text('{"floatBallPos":{"x":true,"y":"bad"}}')
                self.assertNotIn('floatBallPos',load_prefs())
                backend=MagicMock();backend.call.return_value={}
                bridge=Bridge(backend);bridge._window=MagicMock()
                self.assertFalse(bridge.snapshot()['shaded'])
                bridge.action('set_mode',{'mode':'float'})
                self.assertTrue(bridge.snapshot()['shaded'])
                bridge.action('set_shade',{'shaded':False})
                self.assertFalse(bridge.snapshot()['shaded'])
                self.assertEqual(bridge.action('set_platter_card',{'open':True}),{'open':True})
                bridge._window._set_platter_card.assert_called_with(True)
                with self.assertRaises(ValueError):bridge.action('set_platter_card',{'open':'yes'})

    def test_ack_offline_ssh_preference_validates_dedupes_and_persists(self):
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/'web-ui.json'
            with patch('web_dashboard.PREFS',path),patch('web_dashboard.DATA',Path(temp)):
                bridge=Bridge(MagicMock());bridge._window=MagicMock()
                self.assertTrue(bridge.action('prefs',{'ackOfflineSsh':['srv-1','srv-2','srv-1']}))
                self.assertEqual(load_prefs()['ackOfflineSsh'],['srv-1','srv-2'])
                self.assertTrue(bridge.action('prefs',{'ackOfflineSsh':[]}))
                self.assertEqual(load_prefs()['ackOfflineSsh'],[])
                for bad in ('srv-1',[''],[123],['a'*200],[f's{i}' for i in range(65)]):
                    with self.subTest(bad=bad):
                        with self.assertRaises(ValueError):bridge.action('prefs',{'ackOfflineSsh':bad})
                path.write_text('{"ackOfflineSsh":["ok",123,"","ok"]}')
                self.assertEqual(load_prefs()['ackOfflineSsh'],['ok'])

    def test_ssh_disk_normalization_and_check_action(self):
        import ssh_status_tray as ssh_api
        from headless_backend import normalize_disks,summarize_disks
        # Handles PS 5.1 single-object dict, TB formatting, severity levels, and filters malformed entries
        single=normalize_disks({'drive':'C:','free_gb':14.8,'total_gb':500.0,'used_percent':97})
        self.assertEqual(len(single),1)
        self.assertEqual((single[0]['drive'],single[0]['free_text'],single[0]['level']),('C:','14.8 GB','danger'))
        multi=normalize_disks([
            {'drive':'C:','free_gb':124.4,'total_gb':476.0,'used_percent':74},
            {'drive':'E:','free_gb':1454.1,'total_gb':3726.0,'used_percent':61},
            {'drive':'D:','free_gb':45.0,'total_gb':500.0},
            {'drive':'C:','free_gb':99.0,'total_gb':500.0},  # duplicate ignored
            {'drive':'X:','free_gb':float('nan'),'total_gb':100.0},
        ])
        self.assertEqual([d['drive'] for d in multi],['C:','E:','D:'])
        self.assertEqual(multi[1]['free_text'],'1.42 TB')
        self.assertEqual(multi[2]['level'],'warn')
        summary,level,worst=summarize_disks(multi)
        self.assertIn('C: 剩 124 GB',summary)
        self.assertIn('E: 剩 1.42 TB',summary)
        self.assertEqual(level,'warn')
        self.assertEqual(worst['drive'],'D:')

        # ssh_api.disk_check parses single-dict JSON cleanly
        cfg=ssh_api.normalize_config({'display_name':'SimA','host':'10.0.0.1','user':'alice'})
        with patch.object(ssh_api,'find_ssh_exe',return_value='ssh.exe'), \
             patch.object(ssh_api,'_run_ssh',return_value=(0,42,'{"ok":true,"disks":{"drive":"E:","free_gb":820.5,"total_gb":2048.0,"used_percent":60}}','','')):
            checked=ssh_api.disk_check(cfg)
        self.assertTrue(checked['ok'])
        self.assertEqual(len(checked['disks']),1)
        self.assertEqual(checked['disks'][0]['drive'],'E:')

        # HeadlessService ssh_disk_check caches result into snapshot and blocks preview mode
        from types import SimpleNamespace as NS
        api=MagicMock()
        api.cache_matches.return_value=True
        api.read_state.return_value={'timestamp':1e12,'state':'ok','ssh_ok':True,'metrics':{}}
        api.disk_check.return_value={'ok':True,'timestamp':1e12+10,'ms':35,'disks':[{'drive':'C:','free_gb':120.0,'total_gb':480.0,'used_percent':75}]}
        profile=NS(id='srv-a',cfg=cfg,api=api,configured=True,backend=NS(_track_proc=None,_balloon_queue=None))
        svc=HeadlessService(start_collectors=False,configure_config=False,readers={})
        try:
            svc._profiles=NS(profiles=[profile])
            res=svc.dispatch('ssh_disk_check',{'id':'srv-a'})
            self.assertTrue(res['ok'])
            self.assertEqual(res['disk_summary'],'C: 剩 120 GB')
            snap=svc.snapshot()
            self.assertEqual(snap['ssh'][0]['disks'][0]['drive'],'C:')
            self.assertEqual(snap['ssh'][0]['disk_level'],'ok')
        finally:
            svc._profiles=None
            svc.close()

        # Bridge validates ssh_disk_check arguments strictly
        backend=MagicMock();bridge=Bridge(backend)
        bridge.action('ssh_disk_check',{'id':'srv-a'})
        backend.call.assert_called_with('ssh_disk_check',{'id':'srv-a'})
        for bad in ({},{'id':''},{'id':123},{'id':'srv-a','extra':1}):
            with self.subTest(bad=bad):
                with self.assertRaises(ValueError):bridge.action('ssh_disk_check',bad)

"""Windows desktop behaviors for the HTML window; no proxy side effects."""
import ctypes
import json
import math
import sys
import time
from ctypes import wintypes

HT={'nw':13,'ne':14,'sw':16,'se':17,'n':12,'s':15,'w':10,'e':11}
GESTURE_NODE='__agentglass_native_gesture_v1__'
BALL_SIZE=104
PLATTER_SIZE=384
PLATTER_CARD_EXT=278


def decode_gesture_message(raw, now=None):
    """Accept only our short-lived WebView2 mouse-down message."""
    try:
        message=json.loads(raw)
        if not isinstance(message,list) or len(message)!=3 or message[0]!='pywebviewEventHandler':return None
        data=json.loads(message[1])
        if (not isinstance(data,dict) or data.get('nodeId')!=GESTURE_NODE or
                data.get('event')!={'type':'agentglass-gesture'}):return None
        edge=data.get('edge')
        if edge is not None and edge not in HT:return None
        x,y,at=(data.get(k) for k in ('x','y','at'))
        if any(isinstance(v,bool) or not isinstance(v,(int,float)) or not math.isfinite(v)
               for v in (x,y,at)):return None
        if not (0<=x<=4096 and 0<=y<=4096):return None
        current=time.time()*1000 if now is None else now
        if not -100<=current-at<=1000:return None
        return edge,{'x':x,'y':y}
    except (TypeError,ValueError,KeyError):
        return None


def gesture_rect(rect,dx,dy,edge,min_width=350,min_height=260):
    left,top,right,bottom=rect
    if not edge:return left+dx,top+dy,right+dx,bottom+dy
    if 'w' in edge:left=min(left+dx,right-min_width)
    if 'e' in edge:right=max(right+dx,left+min_width)
    if 'n' in edge:top=min(top+dy,bottom-min_height)
    if 's' in edge:bottom=max(bottom+dy,top+min_height)
    return left,top,right,bottom


def snap_to_edges(rect,work_rect,threshold=18,margin=6):
    """Magnetically align a dragged window to nearby monitor work-area edges."""
    left,top,right,bottom=rect
    w,h=right-left,bottom-top
    w_left,w_top,w_right,w_bottom=work_rect
    nx,ny=left,top
    snapped=False
    if abs(left-w_left)<=threshold:
        nx=w_left+margin;snapped=True
    elif abs(right-w_right)<=threshold:
        nx=w_right-w-margin;snapped=True
    if abs(top-w_top)<=threshold:
        ny=w_top+margin;snapped=True
    elif abs(bottom-w_bottom)<=threshold:
        ny=w_bottom-h-margin;snapped=True
    return round(nx),round(ny),round(w),round(h),snapped


def popover_rect(work_rect,monitor_rect,cursor,width,height,margin=10):
    """Anchor the compact tray popover cleanly inside the taskbar monitor work area."""
    w_left,w_top,w_right,w_bottom=work_rect
    m_left,m_top,m_right,_=monitor_rect
    w=min(round(width),max(240,w_right-w_left-2*margin))
    h=min(round(height),max(240,w_bottom-w_top-2*margin))
    cx,cy=cursor if cursor else (w_right-w//2,w_bottom)
    clamp_x=lambda val:max(w_left+margin,min(round(val),w_right-w-margin))
    clamp_y=lambda val:max(w_top+margin,min(round(val),w_bottom-h-margin))
    if w_top>m_top:
        return clamp_x(cx-w//2),w_top+margin,w,h,False
    if w_left>m_left:
        return w_left+margin,clamp_y(cy-h//2),w,h,False
    if w_right<m_right:
        return w_right-w-margin,clamp_y(cy-h//2),w,h,False
    return clamp_x(cx-w//2),w_bottom-h-margin,w,h,True


def anchored_fit_rect(rect,target_height,work_rect,anchor_bottom=False,min_height=260):
    """Resize height while preserving the anchored edge inside the work area."""
    left,top,right,bottom=rect
    w=max(240,right-left)
    w_left,w_top,w_right,w_bottom=work_rect
    max_h=max(min_height,w_bottom-w_top-16)
    h=max(min_height,min(round(target_height),max_h))
    new_top=(bottom-h) if anchor_bottom else top
    new_left=max(w_left+8,min(left,w_right-w-8)) if (w_right-w_left)>=w+16 else w_left
    new_top=max(w_top+8,min(new_top,w_bottom-h-8)) if (w_bottom-w_top)>=h+16 else w_top
    return round(new_left),round(new_top),round(w),round(h)


def main_rect(saved_geom,work_rect,scale=1.0,default_size=(860,620),max_width=1200,max_height=1400):
    """Compute a clamped desktop rectangle for the main workbench or floating widget."""
    w_left,w_top,w_right,w_bottom=work_rect
    avail_w=max(320,w_right-w_left-16)
    avail_h=max(260,w_bottom-w_top-16)
    geom=saved_geom if isinstance(saved_geom,dict) else {}
    def _num(key,fallback,low,high,reset_over_high=False):
        try:value=int(geom.get(key,fallback))
        except (TypeError,ValueError):value=fallback
        if reset_over_high and value>high:return fallback
        return max(low,min(high,value))
    w=min(round(_num('width',default_size[0],350,max_width,reset_over_high=True)*scale),avail_w)
    h=min(round(_num('height',default_size[1],260,max_height,reset_over_high=False)*scale),avail_h)
    if isinstance(geom.get('x'),int) and isinstance(geom.get('y'),int):
        x=max(w_left+8,min(geom['x'],w_right-w-8))
        y=max(w_top+8,min(geom['y'],w_bottom-h-8))
    else:
        x=w_left+(w_right-w_left-w)//2
        y=w_top+(w_bottom-w_top-h)//2
    return round(x),round(y),round(w),round(h)


def ball_rect(saved_pos,work_rect,scale=1.0,size=BALL_SIZE):
    """Compute a clamped square desktop rectangle for the floating ball."""
    w_left,w_top,w_right,w_bottom=work_rect
    s=max(64,round(size*scale))
    margin=round(10*scale)
    if isinstance(saved_pos,dict) and type(saved_pos.get('x')) is int and type(saved_pos.get('y')) is int:
        x=max(w_left+margin,min(saved_pos['x'],w_right-s-margin))
        y=max(w_top+margin,min(saved_pos['y'],w_bottom-s-margin))
    else:
        x=max(w_left+margin,w_right-s-round(20*scale))
        y=max(w_top+margin,w_bottom-s-round(96*scale))
    return round(x),round(y),round(s),round(s)


def expand_from_ball_rect(b_rect,panel_size,work_rect,margin=10):
    """Anchor an expanded floating panel cleanly to the floating ball's quadrant."""
    bx,by,bw,bh=b_rect
    w_left,w_top,w_right,w_bottom=work_rect
    pw=min(round(panel_size[0]),max(260,w_right-w_left-2*margin))
    ph=min(round(panel_size[1]),max(260,w_bottom-w_top-2*margin))
    cx=bx+bw/2
    cy=by+bh/2
    mid_x=(w_left+w_right)/2
    mid_y=(w_top+w_bottom)/2
    nx=(bx+bw-pw) if cx>=mid_x else bx
    ny=(by+bh-ph) if cy>=mid_y else by
    nx=max(w_left+margin,min(nx,w_right-pw-margin))
    ny=max(w_top+margin,min(ny,w_bottom-ph-margin))
    return round(nx),round(ny),round(pw),round(ph)


def expand_platter_rect(b_rect,work_rect,scale=1.0,platter_size=PLATTER_SIZE,margin=8):
    """Center a square circular-platter window around the floating ball inside work_rect."""
    bx,by,bw,bh=b_rect
    w_left,w_top,w_right,w_bottom=work_rect
    m=round(margin*scale)
    max_s=max(220,min(w_right-w_left-2*m,w_bottom-w_top-2*m))
    ps=min(round(platter_size*scale),max_s)
    bcx=bx+bw/2
    bcy=by+bh/2
    nx=max(w_left+m,min(round(bcx-ps/2),w_right-ps-m))
    ny=max(w_top+m,min(round(bcy-ps/2),w_bottom-ps-m))
    return round(nx),round(ny),round(ps),round(ps)


def collapse_platter_rect(p_rect,saved_ball,work_rect,scale=1.0,size=BALL_SIZE,moved=False):
    """Return ball geometry from an expanded platter: keep original dock unless platter was dragged."""
    if not moved and isinstance(saved_ball,dict) and type(saved_ball.get('x')) is int and type(saved_ball.get('y')) is int:
        return ball_rect(saved_ball,work_rect,scale=scale,size=size)
    px,py,pw,ph=p_rect
    s=max(64,round(size*scale))
    target={'x':round(px+pw/2-s/2),'y':round(py+ph/2-s/2)}
    return ball_rect(target,work_rect,scale=scale,size=size)


def choose_platter_card_side(p_rect,work_rect,scale=1.0,card_ext=PLATTER_CARD_EXT,margin=8):
    """Pick 'left' or 'right' for the hover detail card so it stays inside work_rect."""
    px,_,pw,_=p_rect
    w_left,_,w_right,_=work_rect
    ext=round(card_ext*scale)
    m=round(margin*scale)
    can_left=(px-w_left)>=(ext+m)
    can_right=(w_right-(px+pw))>=(ext+m)
    prefer_left=(px+pw/2)>=((w_left+w_right)/2)
    if prefer_left:
        return 'left' if can_left else ('right' if can_right else 'left')
    return 'right' if can_right else ('left' if can_left else 'right')


def platter_card_rect(p_rect,work_rect,scale=1.0,card_ext=PLATTER_CARD_EXT,margin=8):
    """Expand a platter window sideways while keeping the circular wheel at the exact screen position."""
    px,py,pw,ph=p_rect
    w_left,w_top,w_right,w_bottom=work_rect
    ext=round(card_ext*scale)
    m=round(margin*scale)
    side=choose_platter_card_side(p_rect,work_rect,scale=scale,card_ext=card_ext,margin=margin)
    nw=min(pw+ext,max(pw,w_right-w_left-2*m))
    if side=='left':
        nx=max(w_left+m,px+pw-nw)
    else:
        nx=min(px,w_right-nw-m)
        nx=max(w_left+m,nx)
    ny=max(w_top+m,min(py,w_bottom-ph-m))
    return round(nx),round(ny),round(nw),round(ph),side


class TrayClickController:
    """Disambiguate Windows NotifyIcon single-click, double-click, and blur-dismiss."""
    def __init__(self,blur_grace=0.55,double_click_guard=0.65):
        self.blur_grace=blur_grace
        self.double_click_guard=double_click_guard
        self.last_blur=0.0
        self.ignore_click_until=0.0

    def note_blur(self,now):
        self.last_blur=now

    def on_double_click(self,now):
        self.last_blur=0.0
        self.ignore_click_until=now+self.double_click_guard

    def should_queue_single_click(self,now):
        return now>=self.ignore_click_until

    def should_open_popover_on_fire(self,now):
        if now<self.ignore_click_until:
            return False
        if (now-self.last_blur)<self.blur_grace:
            self.last_blur=0.0
            return False
        return True


class _MARGINS(ctypes.Structure):
    _fields_=[
        ('cxLeftWidth',ctypes.c_int),
        ('cxRightWidth',ctypes.c_int),
        ('cyTopHeight',ctypes.c_int),
        ('cyBottomHeight',ctypes.c_int),
    ]


class _ACCENT_POLICY(ctypes.Structure):
    _fields_=[
        ('AccentState',ctypes.c_int),
        ('AccentFlags',ctypes.c_int),
        ('GradientColor',ctypes.c_uint32),
        ('AnimationId',ctypes.c_int),
    ]


class _WINCOMPATTRDATA(ctypes.Structure):
    _fields_=[
        ('Attribute',ctypes.c_int),
        ('Data',ctypes.c_void_p),
        ('SizeOfData',ctypes.c_size_t),
    ]


def native_drag(window,edge=None,pointer=None):
    from System import Action
    window.native.BeginInvoke(Action(lambda:window._gesture_start(edge,pointer)))


def set_window_opacity(window,value):
    handler=getattr(window,'_set_opacity',None)
    if callable(handler):
        handler(max(0,min(100,int(value))))


def set_window_glass(window,mode,theme='dark'):
    handler=getattr(window,'_set_glass',None)
    if callable(handler):
        handler(mode,theme)


def set_window_mode(window,mode,height=None):
    handler=getattr(window,'_set_mode',None)
    if callable(handler):
        handler(mode,height)
        return True
    return False


def set_window_fit(window,height):
    handler=getattr(window,'_set_fit',None)
    if callable(handler):
        handler(height)
        return True
    return False


def set_window_visible_js(window,visible):
    handler=getattr(window,'_set_visible_js',None)
    if callable(handler):
        handler(bool(visible))
        return True
    return False


def set_window_shade(window,shaded):
    handler=getattr(window,'_set_shade',None)
    if callable(handler):
        handler(bool(shaded))
        return True
    return False


def set_window_platter_card(window,open_flag):
    handler=getattr(window,'_set_platter_card',None)
    if callable(handler):
        handler(bool(open_flag))
        return True
    return False


def pick_ssh_key_file(window):
    handler=getattr(window,'_pick_ssh_key',None)
    if callable(handler):
        return handler()
    return ''


def install(window,bridge,icon_path,start_hidden=False):
    from pathlib import Path
    import threading
    from System import Action,EventHandler
    from System.Drawing import Icon,Size
    from System.Windows.Forms import (
        NotifyIcon,ContextMenuStrip,ToolStripSeparator,Timer,MouseButtons,
        AutoScaleMode,ToolTipIcon,OpenFileDialog,DialogResult
    )
    def _pref(key,default=None):
        with bridge._prefs_lock:
            return bridge._prefs.get(key,default)
    def setup():
        form=window.native
        try:form.AutoScaleMode=getattr(AutoScaleMode,'None')
        except AttributeError:pass
        hwnd=int(form.Handle.ToInt64())
        dpi=ctypes.windll.user32.GetDpiForWindow(wintypes.HWND(hwnd)) or 96
        # pywebview sets Size before removing the native frame; WinForms then
        # preserves ClientSize, shrinking the requested size on each restart.
        form.Size=Size(round(window.initial_width*dpi/96),round(window.initial_height*dpi/96))
        init_min=(BALL_SIZE,BALL_SIZE) if bridge._mode=='float' else (350,260)
        form.MinimumSize=Size(round(init_min[0]*dpi/96),round(init_min[1]*dpi/96))
        import win32api,win32gui,win32con
        def _monitor_dpi(monitor,fallback):
            try:
                dx,dy=ctypes.c_uint(),ctypes.c_uint()
                if ctypes.windll.shcore.GetDpiForMonitor(ctypes.c_void_p(int(monitor)),0,ctypes.byref(dx),ctypes.byref(dy))==0 and dx.value:
                    return int(dx.value)
            except (AttributeError,OSError,TypeError,ValueError):
                pass
            return fallback
        mode_state={
            'mode':bridge._mode,
            'anchor_bottom':True,
            'switching':False,
            'native_dialog':False,
            'suppress_blur_until':0.0,
            'last_cursor':None,
            'shaded':bridge._mode=='float',
            'platter_moved':False,
            'card_open':False,
            'card_side':'left',
            'unshaded_width':385,
            'unshaded_height':660,
        }
        tray_clicks=TrayClickController()
        gesture={'active':False,'edge':None}
        gesture_timer=Timer();gesture_timer.Interval=8
        def _snap_current_window():
            if mode_state['mode']=='popover':return
            try:
                cur_rect=win32gui.GetWindowRect(hwnd)
                monitor=win32api.MonitorFromWindow(hwnd,win32con.MONITOR_DEFAULTTONEAREST)
                work=win32api.GetMonitorInfo(monitor)['Work']
                scale=(ctypes.windll.user32.GetDpiForWindow(wintypes.HWND(hwnd)) or 96)/96
                nx,ny,nw,nh,snapped=snap_to_edges(cur_rect,work,threshold=round(18*scale),margin=round(6*scale))
                if snapped and (nx,ny)!=(cur_rect[0],cur_rect[1]):
                    win32gui.SetWindowPos(hwnd,0,nx,ny,nw,nh,win32con.SWP_NOSIZE|win32con.SWP_NOZORDER|win32con.SWP_NOACTIVATE)
            except (OSError,win32gui.error):
                pass
        def stop_gesture():
            was_drag=gesture['active'] and gesture['edge'] is None
            gesture['active']=False;gesture_timer.Stop()
            if was_drag:
                if mode_state['mode']=='float' and not mode_state['shaded']:
                    mode_state['platter_moved']=True
                _snap_current_window()
        def gesture_tick(*_):
            if win32api.GetAsyncKeyState(27)&0x8000:
                stop_gesture();return
            x,y=win32api.GetCursorPos();sx,sy=gesture['cursor']
            if gesture.get('last_point')==(x,y):
                if not win32api.GetAsyncKeyState(1)&0x8000:stop_gesture()
                return
            gesture['last_point']=(x,y)
            scale=(ctypes.windll.user32.GetDpiForWindow(wintypes.HWND(hwnd)) or 96)/96
            is_ball=mode_state['mode']=='float' and mode_state['shaded']
            is_platter=mode_state['mode']=='float' and not mode_state['shaded']
            min_w=round((BALL_SIZE if is_ball else PLATTER_SIZE if is_platter else 350)*scale)
            min_h=round((BALL_SIZE if is_ball else PLATTER_SIZE if is_platter else 260)*scale)
            left,top,right,bottom=gesture_rect(gesture['rect'],x-sx,y-sy,gesture['edge'],min_w,min_h)
            flags=win32con.SWP_NOZORDER|win32con.SWP_NOACTIVATE
            if gesture['edge'] is None:flags|=win32con.SWP_NOSIZE
            win32gui.SetWindowPos(hwnd,0,left,top,right-left,bottom-top,flags)
            if not win32api.GetAsyncKeyState(1)&0x8000:stop_gesture()
        def start_gesture(edge,pointer):
            if mode_state['mode']=='popover':
                return
            if mode_state['mode']=='float' and edge is not None:
                # Both floating ball and radial orbital platter are fixed circular forms.
                return
            if win32api.GetAsyncKeyState(1)&0x8000:
                # Delegate title dragging and edge resizing to the Windows move loop. It
                # follows mouse messages rather than a 16 ms application timer.
                # Keep our timer as a fallback if the system refuses the move.
                start_rect=win32gui.GetWindowRect(hwnd)
                tracing='--preview' in sys.argv and '--move-trace' in sys.argv
                started=time.perf_counter()
                gesture.update(active=True,edge=edge)
                if tracing:gesture['moves']=[]
                else:gesture.pop('moves',None)
                try:
                    x,y=win32api.GetCursorPos()
                    location=(x & 0xffff) | ((y & 0xffff) << 16)
                    win32gui.ReleaseCapture()
                    win32gui.SendMessage(hwnd,win32con.WM_NCLBUTTONDOWN,HT.get(edge,win32con.HTCAPTION),location)
                except (OSError,win32gui.error):
                    pass
                finally:
                    gesture['active']=False
                if tracing:
                    from pathlib import Path
                    path=Path(sys.argv[sys.argv.index('--move-trace')+1])
                    times=gesture['moves']
                    with path.open('a',encoding='utf-8') as output:
                        output.write(json.dumps({'elapsed':time.perf_counter()-started,
                            'moves':len(times),'intervals_ms':[round((b-a)*1000,2) for a,b in zip(times,times[1:],strict=False)],
                            'edge':edge,'moved':win32gui.GetWindowRect(hwnd)!=start_rect})+'\n')
                moved=win32gui.GetWindowRect(hwnd)!=start_rect
                if moved and edge is None:
                    if mode_state['mode']=='float' and not mode_state['shaded']:
                        mode_state['platter_moved']=True
                    _snap_current_window()
                if moved or not win32api.GetAsyncKeyState(1)&0x8000:
                    return
            scale=(ctypes.windll.user32.GetDpiForWindow(wintypes.HWND(hwnd)) or 96)/96
            # Preserve the actual mousedown location across the async JS bridge.
            # A short drag may finish before the callback reaches this thread.
            cursor=(win32gui.ClientToScreen(hwnd,(round(pointer['x']*scale),round(pointer['y']*scale)))
                    if pointer else win32api.GetCursorPos())
            gesture.update(active=True,edge=edge,cursor=cursor,rect=win32gui.GetWindowRect(hwnd),last_point=None)
            gesture_tick()
            if gesture['active']:gesture_timer.Start()
        gesture_timer.Tick+=gesture_tick
        window._gesture_start=start_gesture
        # WebView2 invokes this handler directly on the UI thread.  Passing a
        # mouse-down through pywebview's general API creates a worker thread
        # and queues a second callback, which can arrive after a short drag.
        def native_message(_,event):
            try:
                from urllib.parse import urlsplit
                actual,expected=urlsplit(str(event.Source)),urlsplit(window.real_url)
                if (actual.scheme,actual.hostname,actual.port)!=(expected.scheme,expected.hostname,expected.port):return
                gesture_message=decode_gesture_message(str(event.WebMessageAsJson))
                if gesture_message is not None:start_gesture(*gesture_message)
            except (AttributeError,ValueError,OSError):
                return
        form.browser.webview.WebMessageReceived+=native_message
        # Use native rounded corners rather than a transparent WebView layer.
        # DWM draws the shadow; no bottom-right resize ornament is needed.
        from Microsoft.Win32 import SystemEvents
        from System.Drawing import Color,ColorTranslator
        form.MaximizeBox=False
        hwnd_ref=wintypes.HWND(hwnd)
        def set_composition(state,flags=0,color=0):
            try:
                accent=_ACCENT_POLICY(state,flags,color,0)
                data=_WINCOMPATTRDATA(19,ctypes.cast(ctypes.pointer(accent),ctypes.c_void_p),ctypes.sizeof(accent))
                ctypes.windll.user32.SetWindowCompositionAttribute(hwnd_ref,ctypes.byref(data))
            except (AttributeError,OSError):
                pass
        def apply_glass(mode=None,theme=None):
            with bridge._prefs_lock:
                mode=mode or bridge._prefs.get('glass','acrylic')
                theme=theme or bridge._prefs.get('theme','dark')
                op_val=bridge._prefs.get('opacity',100)
            if mode not in ('liquid','acrylic','mica','solid'):mode='acrylic'
            dark=theme!='light'
            is_orb=(mode_state['mode']=='float')
            try:
                if is_orb:
                    # Pure per-pixel transparent canvas so both the floating ball and
                    # expanded radial orbital platter render as crisp circular shapes
                    # with zero rectangular DWM border, shadow, or square acrylic box.
                    set_composition(0)
                    ctypes.windll.dwmapi.DwmSetWindowAttribute(hwnd_ref,38,ctypes.byref(ctypes.c_int(1)),4)
                    ctypes.windll.dwmapi.DwmSetWindowAttribute(hwnd_ref,2,ctypes.byref(ctypes.c_int(1)),4)
                    ctypes.windll.dwmapi.DwmSetWindowAttribute(hwnd_ref,33,ctypes.byref(ctypes.c_int(1)),4)
                    ctypes.windll.dwmapi.DwmSetWindowAttribute(hwnd_ref,34,ctypes.byref(ctypes.c_uint32(0xFFFFFFFE)),4)
                    margins=_MARGINS(-1,-1,-1,-1)
                    ctypes.windll.dwmapi.DwmExtendFrameIntoClientArea(hwnd_ref,ctypes.byref(margins))
                    form.BackColor=Color.Black
                    form.browser.webview.DefaultBackgroundColor=Color.Transparent
                    form.Opacity=1.0
                    return
                ctypes.windll.dwmapi.DwmSetWindowAttribute(hwnd_ref,2,ctypes.byref(ctypes.c_int(2)),4)
                ctypes.windll.dwmapi.DwmSetWindowAttribute(hwnd_ref,33,ctypes.byref(ctypes.c_int(2)),4)
                ctypes.windll.dwmapi.DwmSetWindowAttribute(hwnd_ref,34,ctypes.byref(ctypes.c_uint32(0xFFFFFFFF)),4)
                ctypes.windll.dwmapi.DwmSetWindowAttribute(hwnd_ref,20,ctypes.byref(ctypes.c_int(1 if dark else 0)),4)
                if mode=='solid':
                    set_composition(0)
                    ctypes.windll.dwmapi.DwmSetWindowAttribute(hwnd_ref,38,ctypes.byref(ctypes.c_int(1)),4)
                    margins=_MARGINS(1,1,1,1)
                    ctypes.windll.dwmapi.DwmExtendFrameIntoClientArea(hwnd_ref,ctypes.byref(margins))
                    solid_color=ColorTranslator.FromHtml('#1b1c20' if dark else '#f2f3f6')
                    form.BackColor=solid_color
                    form.browser.webview.DefaultBackgroundColor=solid_color
                    form.Opacity=max(0,min(100,op_val if type(op_val) is int else 100))/100
                else:
                    margins=_MARGINS(-1,-1,-1,-1)
                    ctypes.windll.dwmapi.DwmExtendFrameIntoClientArea(hwnd_ref,ctypes.byref(margins))
                    form.BackColor=Color.Black
                    form.browser.webview.DefaultBackgroundColor=Color.Transparent
                    # Keep native window opacity at 1.0 in glass modes so text, charts,
                    # and DWM Gaussian blur stay crisp while CSS scales frost density.
                    form.Opacity=1.0
                    if mode=='mica':
                        set_composition(0)
                        ctypes.windll.dwmapi.DwmSetWindowAttribute(hwnd_ref,38,ctypes.byref(ctypes.c_int(2)),4)
                    else:
                        ctypes.windll.dwmapi.DwmSetWindowAttribute(hwnd_ref,38,ctypes.byref(ctypes.c_int(1)),4)
                        tint=0x011e1816 if dark else 0x01f8f5f2
                        set_composition(4,2,tint)
            except (AttributeError,OSError):
                pass
        window._set_glass=lambda m,t:form.BeginInvoke(Action(lambda:apply_glass(m,t)))
        apply_glass()
        def on_system_pref(*_):
            form.BeginInvoke(Action(lambda:apply_glass()))
        SystemEvents.UserPreferenceChanged+=on_system_pref
        def configure_webview(*_):
            try:
                apply_glass()
                core=form.browser.webview.CoreWebView2
                if core is not None and '--devtools' not in sys.argv:
                    core.Settings.AreDefaultContextMenusEnabled=False
            except AttributeError:
                pass
        configure_webview()
        try:
            form.browser.webview.CoreWebView2InitializationCompleted+=configure_webview
        except AttributeError:
            pass
        def apply_opacity(value):
            clamped=max(0,min(100,int(value)))
            with bridge._prefs_lock:
                mode=bridge._prefs.get('glass','acrylic')
            is_orb=(mode_state['mode']=='float')
            level=clamped/100 if (mode=='solid' and not is_orb) else 1.0
            form.BeginInvoke(Action(lambda:setattr(form,'Opacity',level)))
        window._set_opacity=apply_opacity

        dirty={'at':None}
        dpi=ctypes.windll.user32.GetDpiForWindow(wintypes.HWND(hwnd)) or 96
        logical={'dpi':dpi,'width':form.Width*96/dpi,'height':form.Height*96/dpi,'updating':False}

        def _notify_js_mode(mode):
            try:
                core=form.browser.webview.CoreWebView2
                if core is not None:
                    core.ExecuteScriptAsync(f"window.workbench&&window.workbench.setMode&&window.workbench.setMode({json.dumps(mode)})")
            except (AttributeError,OSError):
                pass

        def _notify_js_visible(visible):
            try:
                core=form.browser.webview.CoreWebView2
                if core is not None:
                    flag='true' if visible else 'false'
                    core.ExecuteScriptAsync(f"window.workbench&&window.workbench.setVisible&&window.workbench.setVisible({flag})")
            except (AttributeError,OSError):
                pass
        window._set_visible_js=lambda v:form.BeginInvoke(Action(lambda:_notify_js_visible(v)))

        def pick_ssh_key_sync():
            done=threading.Event();chosen=['']
            def show_dlg():
                mode_state['native_dialog']=True
                _apply_topmost(False)
                try:
                    dlg=OpenFileDialog()
                    dlg.Title='选择 SSH 私钥文件'
                    ssh_dir=Path.home()/'.ssh'
                    if ssh_dir.is_dir():dlg.InitialDirectory=str(ssh_dir)
                    dlg.RestoreDirectory=True
                    if dlg.ShowDialog(form)==DialogResult.OK:
                        chosen[0]=str(dlg.FileName or '')
                except Exception:
                    pass
                finally:
                    mode_state['native_dialog']=False
                    _apply_topmost(mode_state['mode'] in ('popover','float'))
                    done.set()
            form.BeginInvoke(Action(show_dlg))
            done.wait(timeout=300)
            return chosen[0]
        window._pick_ssh_key=pick_ssh_key_sync

        def _apply_topmost(topmost):
            topmost=bool(topmost)
            form.TopMost=topmost
            try:
                cur_hwnd=int(form.Handle.ToInt64())
                has_topmost=bool(win32gui.GetWindowLong(cur_hwnd,win32con.GWL_EXSTYLE)&win32con.WS_EX_TOPMOST)
                if has_topmost!=topmost:
                    form.TopMost=not topmost
                    form.TopMost=topmost
                    insert=win32con.HWND_TOPMOST if topmost else win32con.HWND_NOTOPMOST
                    win32gui.SetWindowPos(cur_hwnd,insert,0,0,0,0,win32con.SWP_NOMOVE|win32con.SWP_NOSIZE|win32con.SWP_NOACTIVATE)
            except (AttributeError,OSError,win32gui.error):
                pass

        def _notify_js_shaded(shaded):
            try:
                core=form.browser.webview.CoreWebView2
                if core is not None:
                    flag='true' if shaded else 'false'
                    core.ExecuteScriptAsync(f"window.workbench&&window.workbench.setShaded&&window.workbench.setShaded({flag})")
            except (AttributeError,OSError):
                pass

        def _notify_js_platter_side(side,card_open=None):
            try:
                core=form.browser.webview.CoreWebView2
                if core is not None:
                    if card_open is None:
                        core.ExecuteScriptAsync(f"window.workbench&&window.workbench.setPlatterSide&&window.workbench.setPlatterSide({json.dumps(side)})")
                    else:
                        flag='true' if card_open else 'false'
                        core.ExecuteScriptAsync(f"window.workbench&&window.workbench.setPlatterCard&&window.workbench.setPlatterCard({flag},{json.dumps(side)})")
            except (AttributeError,OSError):
                pass

        def _wheel_rect_from_current(rect,scale):
            """Extract the circular wheel sub-rect from current window rect (even when side card is open)."""
            ps=round(PLATTER_SIZE*scale)
            rx,ry,rw,rh=rect[0],rect[1],rect[2]-rect[0],rect[3]-rect[1]
            if mode_state.get('card_open') and rw>ps:
                wx=(rect[2]-ps) if mode_state.get('card_side')=='left' else rx
                return (wx,ry,ps,rh)
            return (rx,ry,rw,rh)

        def _save_mode_geom(mode_name):
            cur_dpi=ctypes.windll.user32.GetDpiForWindow(wintypes.HWND(hwnd)) or 96
            lw=round(form.Width*96/cur_dpi);lh=round(form.Height*96/cur_dpi)
            if mode_name=='float':
                if mode_state['shaded']:
                    with bridge._prefs_lock:
                        bridge._prefs['floatBallPos']={'x':int(form.Left),'y':int(form.Top)}
                        bridge._prefs['floatStripReady']=True
                        bridge._save()
                elif mode_state.get('platter_moved'):
                    scale=cur_dpi/96
                    s=max(64,round(BALL_SIZE*scale))
                    wx,wy,ww,wh=_wheel_rect_from_current((form.Left,form.Top,form.Right,form.Bottom),scale)
                    with bridge._prefs_lock:
                        bridge._prefs['floatBallPos']={
                            'x':int(round(wx+ww/2-s/2)),
                            'y':int(round(wy+wh/2-s/2)),
                        }
                        bridge._prefs['floatStripReady']=True
                        bridge._save()
                return
            if mode_name=='main' and lw<480:return
            if mode_name=='popover' and (lw<320 or lw>440):return
            key='mainGeometry' if mode_name=='main' else 'floatGeometry'
            entry={'x':form.Left,'y':form.Top,'width':lw,'height':lh}
            with bridge._prefs_lock:
                bridge._prefs[key]=entry
                if mode_name=='main':bridge._prefs['geometry']=dict(entry)
                bridge._save()

        def apply_platter_card(open_flag):
            if mode_state['mode']!='float' or mode_state['shaded']:return
            open_flag=bool(open_flag)
            if mode_state['card_open']==open_flag:
                _notify_js_platter_side(mode_state['card_side'],open_flag)
                return
            mode_state['switching']=True
            logical['updating']=True
            try:
                cur_dpi=ctypes.windll.user32.GetDpiForWindow(wintypes.HWND(hwnd)) or 96
                scale=cur_dpi/96
                monitor=win32api.MonitorFromWindow(hwnd,win32con.MONITOR_DEFAULTTONEAREST)
                work=win32api.GetMonitorInfo(monitor)['Work']
                rect=win32gui.GetWindowRect(hwnd)
                wheel_rect=_wheel_rect_from_current(rect,scale)
                if open_flag:
                    nx,ny,nw,nh,side=platter_card_rect(wheel_rect,work,scale=scale)
                    mode_state['card_open']=True
                    mode_state['card_side']=side
                else:
                    ps=round(PLATTER_SIZE*scale)
                    nx,ny,nw,nh=wheel_rect[0],wheel_rect[1],ps,ps
                    side=choose_platter_card_side((nx,ny,nw,nh),work,scale=scale)
                    mode_state['card_open']=False
                    mode_state['card_side']=side
                form.MinimumSize=Size(nw,nh)
                win32gui.SetWindowPos(hwnd,0,nx,ny,nw,nh,win32con.SWP_NOZORDER|win32con.SWP_NOACTIVATE)
                logical.update(dpi=cur_dpi,width=nw/scale,height=nh/scale)
                _notify_js_platter_side(side,open_flag)
            finally:
                logical['updating']=False
                mode_state['switching']=False
        window._set_platter_card=lambda f:form.BeginInvoke(Action(lambda:apply_platter_card(f)))

        def apply_shade(shaded):
            if mode_state['mode']!='float':return
            shaded=bool(shaded)
            if mode_state['shaded']==shaded:return
            mode_state['switching']=True
            logical['updating']=True
            try:
                cur_dpi=ctypes.windll.user32.GetDpiForWindow(wintypes.HWND(hwnd)) or 96
                scale=cur_dpi/96
                monitor=win32api.MonitorFromWindow(hwnd,win32con.MONITOR_DEFAULTTONEAREST)
                work=win32api.GetMonitorInfo(monitor)['Work']
                rect=win32gui.GetWindowRect(hwnd)
                if shaded:
                    wheel_rect=_wheel_rect_from_current(rect,scale)
                    mode_state['card_open']=False
                    saved_ball=_pref('floatBallPos')
                    moved=bool(mode_state.get('platter_moved'))
                    b_work=work
                    b_scale=scale
                    if not moved and isinstance(saved_ball,dict) and type(saved_ball.get('x')) is int and type(saved_ball.get('y')) is int:
                        b_mon=win32api.MonitorFromPoint((saved_ball['x'],saved_ball['y']),win32con.MONITOR_DEFAULTTONEAREST)
                        b_work=win32api.GetMonitorInfo(b_mon)['Work']
                        b_scale=_monitor_dpi(b_mon,cur_dpi)/96
                    nx,ny,nw,nh=collapse_platter_rect(wheel_rect,saved_ball,b_work,scale=b_scale,moved=moved)
                    if moved:
                        with bridge._prefs_lock:
                            bridge._prefs['floatBallPos']={'x':int(nx),'y':int(ny)}
                            bridge._save()
                    mode_state['shaded']=True
                    mode_state['platter_moved']=False
                    bridge._shaded=True
                    form.MinimumSize=Size(nw,nh)
                    win32gui.SetWindowPos(hwnd,0,nx,ny,nw,nh,win32con.SWP_NOZORDER|win32con.SWP_NOACTIVATE)
                    logical.update(dpi=cur_dpi,width=nw/scale,height=nh/scale)
                else:
                    # Save current floating ball coordinates before blooming into circular radial platter
                    with bridge._prefs_lock:
                        bridge._prefs['floatBallPos']={'x':int(rect[0]),'y':int(rect[1])}
                        bridge._save()
                    nx,ny,nw,nh=expand_platter_rect((rect[0],rect[1],rect[2]-rect[0],rect[3]-rect[1]),work,scale=scale)
                    side=choose_platter_card_side((nx,ny,nw,nh),work,scale=scale)
                    mode_state['shaded']=False
                    mode_state['platter_moved']=False
                    mode_state['card_open']=False
                    mode_state['card_side']=side
                    bridge._shaded=False
                    _notify_js_platter_side(side,False)
                    form.MinimumSize=Size(nw,nh)
                    win32gui.SetWindowPos(hwnd,0,nx,ny,nw,nh,win32con.SWP_NOZORDER|win32con.SWP_NOACTIVATE)
                    logical.update(dpi=cur_dpi,width=nw/scale,height=nh/scale)
                _notify_js_shaded(shaded)
            finally:
                logical['updating']=False
                mode_state['switching']=False
        window._set_shade=lambda s:form.BeginInvoke(Action(lambda:apply_shade(s)))

        def _place_dpi_safe(x,y,w_px,h_px,m_dpi,work=None):
            is_ball=(mode_state['mode']=='float' and mode_state['shaded'])
            is_platter=(mode_state['mode']=='float' and not mode_state['shaded'])
            min_w=BALL_SIZE if is_ball else PLATTER_SIZE if is_platter else 350
            min_h=BALL_SIZE if is_ball else PLATTER_SIZE if is_platter else 260
            form.MinimumSize=Size(round(min_w*m_dpi/96),round(min_h*m_dpi/96))
            win32gui.SetWindowPos(hwnd,0,x,y,w_px,h_px,win32con.SWP_NOZORDER|win32con.SWP_NOACTIVATE)
            nd=ctypes.windll.user32.GetDpiForWindow(wintypes.HWND(hwnd)) or m_dpi
            if nd!=m_dpi and m_dpi>0:
                form.MinimumSize=Size(round(min_w*nd/96),round(min_h*nd/96))
                w_px=round(w_px*nd/m_dpi)
                h_px=round(h_px*nd/m_dpi)
                if work is not None:
                    w_left,w_top,w_right,w_bottom=work
                    w_px=min(w_px,max(64,w_right-w_left-16))
                    h_px=min(h_px,max(64,w_bottom-w_top-16))
                    x=max(w_left+8,min(x,w_right-w_px-8))
                    y=max(w_top+8,min(y,w_bottom-h_px-8))
                win32gui.SetWindowPos(hwnd,0,x,y,w_px,h_px,win32con.SWP_NOZORDER|win32con.SWP_NOACTIVATE)
            logical.update(dpi=nd,width=w_px*96/nd,height=h_px*96/nd)

        def restore_opacity(*_):
            form.Opacity=1.0
            with bridge._prefs_lock:
                bridge._prefs['opacity']=100
                bridge._save()
            bridge.set_visible(True)

        def open_mode(mode,height=None,activate=True,cursor=None):
            if mode not in ('main','popover','float'):return
            prev_mode=mode_state['mode']
            if prev_mode in ('main','float') and prev_mode!=mode and not mode_state['switching']:
                _save_mode_geom(prev_mode)
            mode_state['switching']=True
            logical['updating']=True
            dirty['at']=None
            if mode_state['shaded'] or mode_state['card_open']:
                mode_state['shaded']=False
                mode_state['card_open']=False
                try:
                    cur_dpi0=ctypes.windll.user32.GetDpiForWindow(wintypes.HWND(hwnd)) or 96
                    form.MinimumSize=Size(round(350*cur_dpi0/96),round(260*cur_dpi0/96))
                    core=form.browser.webview.CoreWebView2
                    if core is not None:
                        core.ExecuteScriptAsync("window.workbench&&window.workbench.setShaded&&window.workbench.setShaded(false)")
                except (AttributeError,OSError):
                    pass
            try:
                cur_dpi=ctypes.windll.user32.GetDpiForWindow(wintypes.HWND(hwnd)) or 96
                mode_state['mode']=mode
                bridge._mode=mode
                if mode in ('main','float'):
                    with bridge._prefs_lock:
                        bridge._prefs['windowMode']=mode
                        bridge._save()
                if mode=='main':
                    mode_state['shaded']=False
                    saved=_pref('mainGeometry')
                    point=(saved['x'],saved['y']) if isinstance(saved,dict) and isinstance(saved.get('x'),int) and isinstance(saved.get('y'),int) else None
                    monitor=win32api.MonitorFromPoint(point,win32con.MONITOR_DEFAULTTONEAREST) if point else win32api.MonitorFromWindow(hwnd,win32con.MONITOR_DEFAULTTONEAREST)
                    work=win32api.GetMonitorInfo(monitor)['Work']
                    m_dpi=_monitor_dpi(monitor,cur_dpi)
                    x,y,w_px,h_px=main_rect(saved,work,scale=m_dpi/96,default_size=(860,620))
                    mode_state['anchor_bottom']=False
                elif mode=='popover':
                    mode_state['shaded']=False
                    if cursor is None and prev_mode=='float' and bridge._visible:
                        monitor=win32api.MonitorFromWindow(hwnd,win32con.MONITOR_DEFAULTTONEAREST)
                        info=win32api.GetMonitorInfo(monitor)
                        work=info['Work']
                        m_dpi=_monitor_dpi(monitor,cur_dpi)
                        w_px=round(420*m_dpi/96)
                        h_px=round((height or max(320,min(540,round(form.Height*96/cur_dpi))))*m_dpi/96)
                        w_left,w_top,w_right,w_bottom=work
                        x=max(w_left+8,min(form.Left,w_right-w_px-8))
                        y=max(w_top+8,min(form.Top,w_bottom-h_px-8))
                        mode_state['anchor_bottom']=(y+h_px>=w_bottom-round(40*m_dpi/96))
                    else:
                        point=cursor or mode_state['last_cursor'] or win32api.GetCursorPos()
                        monitor=win32api.MonitorFromPoint(point,win32con.MONITOR_DEFAULTTONEAREST)
                        info=win32api.GetMonitorInfo(monitor)
                        m_dpi=_monitor_dpi(monitor,cur_dpi)
                        w_px=round(420*m_dpi/96)
                        h_px=round((height or 450)*m_dpi/96)
                        x,y,w_px,h_px,anchor_bottom=popover_rect(info['Work'],info['Monitor'],point,w_px,h_px)
                        mode_state['anchor_bottom']=anchor_bottom
                else:
                    # Float mode enters as a compact circular Floating Ball by default.
                    mode_state['shaded']=True
                    mode_state['anchor_bottom']=False
                    saved_ball=_pref('floatBallPos')
                    if isinstance(saved_ball,dict) and type(saved_ball.get('x')) is int and type(saved_ball.get('y')) is int:
                        monitor=win32api.MonitorFromPoint((saved_ball['x'],saved_ball['y']),win32con.MONITOR_DEFAULTTONEAREST)
                        work=win32api.GetMonitorInfo(monitor)['Work']
                        m_dpi=_monitor_dpi(monitor,cur_dpi)
                        x,y,w_px,h_px=ball_rect(saved_ball,work,scale=m_dpi/96)
                    else:
                        monitor=win32api.MonitorFromWindow(hwnd,win32con.MONITOR_DEFAULTTONEAREST)
                        work=win32api.GetMonitorInfo(monitor)['Work']
                        m_dpi=_monitor_dpi(monitor,cur_dpi)
                        x,y,w_px,h_px=ball_rect(None,work,scale=m_dpi/96)
                apply_glass()
                bridge._shaded=bool(mode_state['shaded'])
                _place_dpi_safe(x,y,w_px,h_px,m_dpi,work if mode!='popover' else info['Work'])
                if form.Opacity<=0 or _pref('opacity',100)<=0:
                    restore_opacity()
                elif not bridge._visible:
                    bridge.set_visible(True)
                _notify_js_mode(mode)
                _notify_js_shaded(mode_state['shaded'])
                mode_state['suppress_blur_until']=time.monotonic()+0.45
                if activate:
                    form.Activate()
                    try:win32gui.SetForegroundWindow(hwnd)
                    except (OSError,win32gui.error):pass
                if not mode_state['native_dialog']:
                    _apply_topmost(mode in ('popover','float'))
            finally:
                logical['updating']=False
                mode_state['switching']=False

        def apply_fit(target_h):
            if mode_state['mode']!='popover':
                return
            if not bridge._visible:
                return
            mode_state['switching']=True
            logical['updating']=True
            try:
                cur_dpi=ctypes.windll.user32.GetDpiForWindow(wintypes.HWND(hwnd)) or 96
                monitor=win32api.MonitorFromWindow(hwnd,win32con.MONITOR_DEFAULTTONEAREST)
                work=win32api.GetMonitorInfo(monitor)['Work']
                rect=win32gui.GetWindowRect(hwnd)
                anchor_b=(mode_state['mode']=='popover' and mode_state['anchor_bottom'])
                nx,ny,nw,nh=anchored_fit_rect(rect,round(target_h*cur_dpi/96),work,anchor_bottom=anchor_b,min_height=round(260*cur_dpi/96))
                mode_state['suppress_blur_until']=max(mode_state['suppress_blur_until'],time.monotonic()+0.25)
                win32gui.SetWindowPos(hwnd,0,nx,ny,nw,nh,win32con.SWP_NOZORDER|win32con.SWP_NOACTIVATE)
                logical['height']=nh*96/cur_dpi
            finally:
                logical['updating']=False
                mode_state['switching']=False

        window._set_mode=lambda m,h=None:form.BeginInvoke(Action(lambda:open_mode(m,height=h,activate=True)))
        window._set_fit=lambda h:form.BeginInvoke(Action(lambda:apply_fit(h)))

        # Leave the HWND intact: changing ShowInTaskbar here recreates it and
        # aborts WebView2's asynchronous controller initialization.
        icon=NotifyIcon();icon.Icon=Icon(str(icon_path));icon.Text='汪汪工作台';icon.Visible=True
        menu=ContextMenuStrip()
        menu.Items.Add('打开小窗口',None,EventHandler(lambda *_:open_mode('popover',activate=True)))
        menu.Items.Add('打开大窗口',None,EventHandler(lambda *_:open_mode('main',activate=True)))
        menu.Items.Add('切换悬浮球',None,EventHandler(lambda *_:open_mode('float',activate=True)))
        menu.Items.Add(ToolStripSeparator())
        menu.Items.Add('刷新状态',None,EventHandler(lambda *_:bridge.action('refresh',{})))
        value=_pref('opacity',100)
        glass_mode=_pref('glass','acrylic')
        form.Opacity=(max(0,min(100,value if type(value) is int else 100))/100) if glass_mode=='solid' else 1.0
        menu.Items.Add('恢复不透明度（100%）',None,EventHandler(restore_opacity))
        menu.Items.Add('退出',None,EventHandler(lambda *_:bridge.action('quit',{})))
        icon.ContextMenuStrip=menu

        click_timer=Timer();click_timer.Interval=240
        def on_single_click_fire(*_):
            click_timer.Stop()
            now=time.monotonic()
            if not tray_clicks.should_open_popover_on_fire(now):
                return
            if bridge._visible and mode_state['mode']=='popover':
                bridge.set_visible(False)
                return
            if bridge._visible and mode_state['mode']=='float':
                if form.Opacity<=0 or _pref('opacity',100)<=0:
                    restore_opacity()
                elif mode_state['shaded']:
                    apply_shade(False)
                else:
                    form.Activate()
                    try:win32gui.SetForegroundWindow(hwnd)
                    except (OSError,win32gui.error):pass
                return
            open_mode('popover',activate=True,cursor=mode_state['last_cursor'])
        click_timer.Tick+=on_single_click_fire

        def on_tray_click(_,e):
            if e.Button!=MouseButtons.Left:return
            now=time.monotonic()
            if not tray_clicks.should_queue_single_click(now):
                return
            mode_state['last_cursor']=win32api.GetCursorPos()
            click_timer.Stop();click_timer.Start()

        def on_tray_double_click(_,e):
            if e.Button!=MouseButtons.Left:return
            click_timer.Stop()
            tray_clicks.on_double_click(time.monotonic())
            open_mode('main',activate=True)

        icon.MouseClick+=on_tray_click
        icon.MouseDoubleClick+=on_tray_double_click

        def on_deactivate(*_):
            if mode_state['mode']!='popover' or not bridge._visible or mode_state['native_dialog']:
                return
            if '--preview' in sys.argv or mode_state['switching'] or gesture.get('active'):
                return
            if time.monotonic()<mode_state['suppress_blur_until']:
                return
            try:
                fg=win32gui.GetForegroundWindow()
                if fg==hwnd or (fg and win32gui.IsChild(hwnd,fg)):
                    return
            except (OSError,win32gui.error):
                pass
            tray_clicks.note_blur(time.monotonic())
            bridge.set_visible(False)
        form.Deactivate+=on_deactivate

        timer=Timer();timer.Interval=200
        def changed(*_):
            if gesture.get('active') and 'moves' in gesture:
                gesture['moves'].append(time.perf_counter())
            if mode_state['switching'] or mode_state['mode']=='popover':
                return
            dirty['at']=time.monotonic()+.7
            now=ctypes.windll.user32.GetDpiForWindow(wintypes.HWND(hwnd)) or 96
            if now==logical['dpi'] and not logical['updating']:
                new_w=form.Width*96/now
                if mode_state['mode']=='float' and new_w>440 and not (gesture.get('active') and gesture.get('edge')):
                    new_w=logical['width']
                logical.update(width=new_w,height=form.Height*96/now)
        form.Resize+=changed;form.Move+=changed

        # Initial placement respects the active startup mode without overwriting mode sizes.
        if bridge._mode=='main':
            saved=_pref('mainGeometry')
            point=(saved['x'],saved['y']) if isinstance(saved,dict) and isinstance(saved.get('x'),int) and isinstance(saved.get('y'),int) else None
            monitor=win32api.MonitorFromPoint(point,win32con.MONITOR_DEFAULTTONEAREST) if point else win32api.MonitorFromWindow(hwnd,win32con.MONITOR_DEFAULTTONEAREST)
            work=win32api.GetMonitorInfo(monitor)['Work']
            m_dpi=_monitor_dpi(monitor,dpi)
            ix,iy,iw,ih=main_rect(saved,work,scale=m_dpi/96,default_size=(860,620))
            logical['updating']=True
            try:_place_dpi_safe(ix,iy,iw,ih,m_dpi,work)
            finally:logical['updating']=False
        elif bridge._mode=='float':
            saved_ball=_pref('floatBallPos')
            preview_platter='--preview' in sys.argv and '--platter' in sys.argv
            mode_state['shaded']=not preview_platter
            bridge._shaded=mode_state['shaded']
            if isinstance(saved_ball,dict) and type(saved_ball.get('x')) is int and type(saved_ball.get('y')) is int:
                monitor=win32api.MonitorFromPoint((saved_ball['x'],saved_ball['y']),win32con.MONITOR_DEFAULTTONEAREST)
                work=win32api.GetMonitorInfo(monitor)['Work']
                m_dpi=_monitor_dpi(monitor,dpi)
                bx,by,bw,bh=ball_rect(saved_ball,work,scale=m_dpi/96)
            else:
                monitor=win32api.MonitorFromWindow(hwnd,win32con.MONITOR_DEFAULTTONEAREST)
                work=win32api.GetMonitorInfo(monitor)['Work']
                m_dpi=_monitor_dpi(monitor,dpi)
                bx,by,bw,bh=ball_rect(None,work,scale=m_dpi/96)
            if preview_platter:
                ix,iy,iw,ih=expand_platter_rect((bx,by,bw,bh),work,scale=m_dpi/96)
                side=choose_platter_card_side((ix,iy,iw,ih),work,scale=m_dpi/96)
                mode_state['card_side']=side
                if '--card' in sys.argv:
                    ix,iy,iw,ih,side=platter_card_rect((ix,iy,iw,ih),work,scale=m_dpi/96)
                    mode_state['card_open']=True
                    mode_state['card_side']=side
            else:
                ix,iy,iw,ih=(bx,by,bw,bh)
            apply_glass()
            logical['updating']=True
            try:_place_dpi_safe(ix,iy,iw,ih,m_dpi,work)
            finally:logical['updating']=False
        elif bridge._mode=='popover':
            point=win32api.GetCursorPos()
            monitor=win32api.MonitorFromPoint(point,win32con.MONITOR_DEFAULTTONEAREST)
            info=win32api.GetMonitorInfo(monitor)
            m_dpi=_monitor_dpi(monitor,dpi)
            ix,iy,iw,ih,anchor_b=popover_rect(info['Work'],info['Monitor'],point,round(420*m_dpi/96),round(450*m_dpi/96))
            mode_state['anchor_bottom']=anchor_b
            logical['updating']=True
            try:_place_dpi_safe(ix,iy,iw,ih,m_dpi,info['Work'])
            finally:logical['updating']=False

        def tick(*_):
            import queue
            now=ctypes.windll.user32.GetDpiForWindow(wintypes.HWND(hwnd)) or 96
            if now!=logical['dpi'] and not mode_state['switching']:
                # .NET Framework hosts don't consistently emit DpiChanged.
                # Use the HWND's actual monitor DPI and the last logical size.
                if gesture['active'] and gesture['edge']:
                    logical.update(width=form.Width*96/now,height=form.Height*96/now)
                logical['dpi']=now;logical['updating']=True
                try:
                    is_ball=(mode_state['mode']=='float' and mode_state['shaded'])
                    is_platter=(mode_state['mode']=='float' and not mode_state['shaded'])
                    min_w=BALL_SIZE if is_ball else PLATTER_SIZE if is_platter else 350
                    min_h=BALL_SIZE if is_ball else PLATTER_SIZE if is_platter else 260
                    form.MinimumSize=Size(round(min_w*now/96),round(min_h*now/96))
                    form.Size=Size(round(logical['width']*now/96),round(logical['height']*now/96))
                finally:logical['updating']=False
                if mode_state['mode']!='popover':dirty['at']=time.monotonic()+.7
            if dirty['at'] is not None and time.monotonic()>dirty['at']:
                dirty['at']=None
                if mode_state['mode'] in ('main','float'):
                    _save_mode_geom(mode_state['mode'])
            try:
                for _ in range(6):
                    event=bridge._backend.events.get_nowait()
                    if event=='show':open_mode('main',activate=True)
                    elif isinstance(event,str) and event.startswith(('opacity:', 'opacity_commit:')):
                        try:
                            value=max(0,min(100,int(event.split(':',1)[1])))
                            with bridge._prefs_lock:
                                glass_mode=bridge._prefs.get('glass','acrylic')
                                if event.startswith('opacity_commit:'):
                                    bridge._prefs['opacity']=value
                                    bridge._save()
                            form.Opacity=(value/100) if glass_mode=='solid' else 1.0
                        except (ValueError,OSError):pass
                    elif isinstance(event,dict) and event.get('type')=='balloon':
                        if '--preview' not in sys.argv and _pref('notifications',True):
                            lvl=event.get('level','info')
                            tip_ico=ToolTipIcon.Error if lvl=='error' else ToolTipIcon.Warning if lvl=='warn' else ToolTipIcon.Info
                            try:icon.ShowBalloonTip(5000,str(event.get('title','汪汪工作台'))[:63],str(event.get('body',''))[:255],tip_ico)
                            except Exception:pass
                    elif event=='dialog_open':
                        mode_state['native_dialog']=True
                        _apply_topmost(False)
                    elif event=='dialog_closed':
                        mode_state['native_dialog']=False
                        # A settings dialog can outlive a hide-to-tray action.
                        if bridge._visible:window.show()
                        _apply_topmost(mode_state['mode'] in ('popover','float'))
                    elif event in ('quit','backend_closed'):
                        bridge._quitting=True;window.destroy()
            except queue.Empty:pass
        timer.Tick+=tick;timer.Start()
        def closing(*_):
            try:SystemEvents.UserPreferenceChanged-=on_system_pref
            except (AttributeError,OSError):pass
            click_timer.Stop();timer.Stop();gesture_timer.Stop();icon.Visible=False;icon.Dispose()
        form.FormClosed+=closing
        # Keep .NET event handlers, tray and timer alive for the window lifetime.
        bridge._native_refs=(icon,menu,timer,tick,click_timer,on_single_click_fire,on_tray_click,on_tray_double_click,
            on_deactivate,open_mode,apply_fit,apply_shade,apply_platter_card,closing,changed,gesture_timer,gesture_tick,start_gesture,
            native_message,configure_webview,restore_opacity,on_system_pref,apply_glass,pick_ssh_key_sync)
        # Disallow navigation away from this local UI; the JS bridge must not
        # be carried into a remote page. All external assets are also blocked.
        def navigation(_,e):
            from urllib.parse import urlsplit
            uri=str(e.Uri)
            actual,expected=urlsplit(uri),urlsplit(window.real_url)
            if uri!='about:blank' and (actual.scheme,actual.hostname,actual.port)!=(expected.scheme,expected.hostname,expected.port):
                e.Cancel=True
        form.browser.webview.NavigationStarting+=navigation
        bridge._native_refs+=(navigation,)
        if start_hidden:
            bridge.set_visible(False)
    window.native.BeginInvoke(Action(setup))

package id.ruangmuse.hub;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.*;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.*;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import androidx.webkit.ProfileStore;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import org.json.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;

public final class MainActivity extends Activity {
    private static final String LOCAL = "https://appassets.androidplatform.net/";
    private static final String MUSE = "https://muse.ai/";
    private static final String SCREENSHOTS = "allowScreenshots";
    private static final String COLUMN_MODE = "monitorColumn";
    private static final int INK = 0xff222139, PURPLE = 0xff6544df;
    private final Map<String,WebView> sessions = new HashMap<>();
    private final Map<String,String> names = new HashMap<>();
    private final List<String> watched = new ArrayList<>();
    private final Map<String,TextView> addresses = new HashMap<>();
    private FrameLayout root;
    private LinearLayout board;
    private ScrollView monitorScroll;
    private int columnScrollY;
    private WebView dashboard;
    private Muse muse;
    private Documents documents;
    private Alerts alerts;
    private boolean ready, resumed, darkBars;
    private volatile boolean autoSession;
    private String savedProfiles="[]";
    private AlertDialog external;
    private int generation=0;
    private String activeReview;
    private Handler main;
    private SharedPreferences prefs;
    private String current;
    private boolean supported, overview;

    @Override public void onCreate(Bundle bundle) {
        super.onCreate(bundle);
        main=new Handler(Looper.getMainLooper());
        prefs = getSharedPreferences("ruang", MODE_PRIVATE);
        applyScreenPrivacy(getWindow());
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.WHITE);
        if (Build.VERSION.SDK_INT >= 35) {
            root.setOnApplyWindowInsetsListener((v,w)->{
                android.graphics.Insets in = w.getInsets(WindowInsets.Type.systemBars() |
                        WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(in.left,in.top,in.right,in.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(root);
        supported = WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE);
        if (supported) cleanProfiles();
        documents=new Documents(this);
        // Never prune avatars on startup. The primary index may be corrupt.
        if(supported){
            JSONArray profiles=new JSONArray();
            try{
                for(String id:ProfileStore.getInstance().getAllProfileNames()){
                    if(id.matches("muse_[0-9a-f-]{36}")&&!pending().contains(id.substring(5)))
                        profiles.put(Muse.json("key",id.substring(5)));
                }
            }catch(RuntimeException ignored){}
            savedProfiles=profiles.toString();
        }
        alerts=new Alerts(this);
        muse=new Muse(this,sessions);
        initDashboard();
    }

    private void applyScreenPrivacy(Window window) {
        if (prefs.getBoolean(SCREENSHOTS, false)) {
            window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
        } else {
            window.addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void configure(WebView v) {
        WebSettings s = v.getSettings();
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setGeolocationEnabled(false);
        s.setSupportMultipleWindows(false);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setSafeBrowsingEnabled(true);
    }

    // The bridge is confined to the packaged dashboard. It never loads network content.
    private void initDashboard() {
        dashboard = new WebView(this);
        configure(dashboard);
        dashboard.getSettings().setBlockNetworkLoads(true);
        dashboard.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                String url = r.getUrl().toString();
                if (url.startsWith(LOCAL)) {
                    String file = url.substring(LOCAL.length());
                    if(file.matches("avatar-[0-9a-f-]{36}[.]webp")){
                        try{
                            WebResourceResponse photo=new WebResourceResponse("image/webp",null,openFileInput(file));
                            photo.setResponseHeaders(Collections.singletonMap("Cache-Control","no-store"));
                            return photo;
                        }catch(IOException ignored){}
                    }
                    if (file.matches("(assets/)?[a-zA-Z0-9_-]+[.](html|css|js|svg|woff2|webp|jpg)")) {
                        String ext = file.substring(file.lastIndexOf('.')+1);
                        String type = switch (ext) {
                            case "js" -> "application/javascript";
                            case "svg" -> "image/svg+xml";
                            case "woff2" -> "font/woff2";
                            case "css" -> "text/css";
                            case "html" -> "text/html";
                            case "jpg" -> "image/jpeg";
                            default -> "image/webp";
                        };
                        try {
                            return new WebResourceResponse(type, null, getAssets().open(file));
                        } catch (IOException ignored) {}
                    }
                }
                return new WebResourceResponse("text/plain","UTF-8",403,"Blocked",
                        Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));
            }
            @Override public boolean onRenderProcessGone(WebView v,RenderProcessGoneDetail detail){
                if(v!=dashboard)return true;
                ready=false;
                autoSession=false;
                generation++;
                muse.pause();
                documents.clear();
                detach(v);
                v.destroy();
                dashboard=null;
                if(!isFinishing()&&!isDestroyed()){
                    clearBoard();
                    initDashboard();
                    toast("Dasbor dimuat ulang. Periksa pengiriman terakhir sebelum mengulang.");
                }
                return true;
            }
            @Override public void onPageFinished(WebView v,String url) {
                if(v!=dashboard)return;
                ready=true;
                if(resumed)muse.resume();
                sync();
                alerts.refresh();
                openNotice();
            }
        });
        dashboard.addJavascriptInterface(new DashboardApi(),"Ruang");
        root.addView(dashboard);
        dashboard.loadUrl(LOCAL+"index.html");
    }

    void event(JSONObject data) {
        if (ready && dashboard!=null && !isDestroyed()) {
            String json=JSONObject.quote(data.toString()).replace("\u2028","\\u2028").replace("\u2029","\\u2029");
            dashboard.evaluateJavascript("window.hubEvent && hubEvent(JSON.parse("+json+"))",null);
        }
    }
    private void openNotice(){
        if(ready && Alerts.LOG.equals(getIntent().getAction())){
            getIntent().setAction(null);
            if(board!=null)toDashboard();
            event(Muse.json("kind","openLog"));
        }
        if(ready && Alerts.OPEN.equals(getIntent().getAction())) {
            getIntent().setAction(null);
            if(board!=null)toDashboard();
            event(Muse.json("kind","openApproval"));
        }
    }
    @Override protected void onNewIntent(Intent i){
        super.onNewIntent(i);
        setIntent(i);openNotice();
    }
    @Override protected void onActivityResult(int code,int status,Intent data){
        super.onActivityResult(code,status,data);
        documents.result(code,status,data);
    }
    @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] results){
        super.onRequestPermissionsResult(code,permissions,results);
        if(code==Alerts.REQUEST)alerts.refresh();
    }

    @SuppressWarnings("deprecation")
    private void applyBars(boolean dark){
        if(isDestroyed())return;
        Window window=getWindow();
        int color=dark?0xff1d2030:Color.WHITE;
        root.setBackgroundColor(color);
        if(Build.VERSION.SDK_INT<35){
            window.setStatusBarColor(color);
            window.setNavigationBarColor(color);
        }
        View decor=window.getDecorView();
        int mask=View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        int flags=decor.getSystemUiVisibility();
        decor.setSystemUiVisibility(dark?flags&~mask:flags|mask);
    }

    private final class DashboardApi {
        @JavascriptInterface public String appVersion(){
            try{return getPackageManager().getPackageInfo(getPackageName(),0).versionName;}
            catch(android.content.pm.PackageManager.NameNotFoundException ex){return "1.2.1";}
        }
        @JavascriptInterface public void setDarkBars(boolean dark){
            runOnUiThread(()->{if(darkBars!=dark){darkBars=dark;applyBars(dark);}});
        }
        @JavascriptInterface public boolean autoSession(){return autoSession;}
        @JavascriptInterface public void setAutoSession(boolean enabled){autoSession=enabled;}
        @JavascriptInterface public String existingProfiles(){return savedProfiles;}
        @JavascriptInterface public String readBackup(){return prefs.getString("configBackup","");}
        @JavascriptInterface public boolean completionAllowed(){return alerts.completionAllowed();}
        @JavascriptInterface public boolean notificationsAllowed(){return alerts.allowed();}
        @JavascriptInterface public String readActivity(){return prefs.getString("work","null");}
        @JavascriptInterface public boolean writeActivity(String value){
            if(value.length()>2500000)return false;
            String old=prefs.getString("work",null);
            if(value.equals(old))return true;
            if(prefs.edit().putString("work",value).commit())return true;
            prefs.edit().putString("work",old).apply();
            return false;
        }
        @JavascriptInterface public boolean supported() { return supported; }
        @JavascriptInterface public boolean screenshotsAllowed() {
            return prefs.getBoolean(SCREENSHOTS, false);
        }
        @JavascriptInterface public boolean setScreenshotsAllowed(boolean allowed) {
            boolean saved = prefs.edit().putBoolean(SCREENSHOTS, allowed).commit();
            // A failed commit may still have changed the in-memory preference.
            if (!saved) prefs.edit().putBoolean(SCREENSHOTS, false).apply();
            runOnUiThread(() -> {
                if (!isDestroyed() && !isFinishing()) applyScreenPrivacy(getWindow());
            });
            return saved;
        }
        @JavascriptInterface public String read() { return prefs.getString("config","null"); }
        @JavascriptInterface public boolean save(String config){return saveRemoving(config,"");}
        @JavascriptInterface public boolean saveRemoving(String config,String removed){
            if(config.length()>2000000)return false;
            if(!removed.isEmpty()&&!removed.matches("[0-9a-f-]{36}"))return false;
            String old=prefs.getString("config",null),backup=prefs.getString("configBackup",null);
            Set<String> before=removed.isEmpty()?Collections.emptySet():pending();
            SharedPreferences.Editor change=prefs.edit().putString("config",config).putString("configBackup",config);
            if(!removed.isEmpty()){
                Set<String> after=new HashSet<>(before);
                after.add(removed);
                change.putStringSet("delete",after);
            }
            if(change.commit())return true;
            SharedPreferences.Editor rollback=prefs.edit().putString("config",old).putString("configBackup",backup);
            if(!removed.isEmpty())rollback.putStringSet("delete",before);
            rollback.apply();
            return false;
        }
        @JavascriptInterface public String history() { return prefs.getString("log","[]"); }
        @JavascriptInterface public void command(String message) {
            runOnUiThread(()->{
                if (isDestroyed() || isFinishing()) return;
                try {
                    JSONObject cmd = new JSONObject(message);
                    String mode = cmd.getString("mode");
                    switch(mode){
                        case "cancelInspect" -> {
                            if(cmd.getString("review").equals(activeReview)){
                                activeReview=null;
                                muse.cancelInspection();
                            }
                            return;
                        }
                        case "alerts" -> {alerts.request();return;}
                        case "pickAvatar" -> {documents.chooseAvatar();return;}
                        case "dropAvatar" -> {
                            String file=cmd.getString("name");
                            if(file.matches("avatar-[0-9a-f-]{36}[.]webp")&&!prefs.getString("config","").contains(file))
                                deleteFile(file);
                            return;
                        }
                        case "completed" -> {
                            String target=cmd.getString("key");
                            if(sessions.containsKey(target))alerts.completed(target,names.get(target));
                            return;
                        }
                        case "diagnose" -> {muse.diagnose();return;}
                        case "pending" -> {alerts.update(cmd.getInt("count"),cmd.getString("ids"));return;}
                        case "categories" -> {muse.categories=cmd.getJSONArray("enabled");return;}
                        case "pickFiles" -> {documents.choose(false);return;}
                        case "pickSkill" -> {documents.choose(true);return;}
                        case "clearFiles" -> {documents.clear();return;}
                    }
                    if ("copy".equals(mode)) {
                        getSystemService(ClipboardManager.class).setPrimaryClip(
                            ClipData.newPlainText("Skill",cmd.getString("text")));
                        toast("Teks disalin");
                        return;
                    }
                    JSONArray accounts = cmd.getJSONArray("accounts");
                    List<String> ids = new ArrayList<>();
                    if (accounts.length()==0 || ("monitor".equals(mode)&&accounts.length()>4)) return;
                    for (int i=0;i<accounts.length();i++) {
                        JSONObject a = accounts.getJSONObject(i);
                        String key = a.getString("key");
                        if (!key.matches("[0-9a-f-]{36}") || ids.contains(key)) return;
                        ids.add(key);
                        names.put(key,a.getString("name"));
                    }
                    String key = ids.get(0);
                    switch (mode) {
                        case "inspect" -> {
                            String review=cmd.getString("review");
                            muse.cancelInspection();
                            activeReview=review;
                            openNext(ids,0,new JSONArray(),review,generation);
                            return;
                        }
                        case "deliver" -> {
                            activeReview=null;
                            String text=cmd.getString("text");
                            if(text.trim().isEmpty()||text.length()>40000)return;
                            String batch=cmd.getString("batch");
                            List<Documents.Attachment> files=documents.take(cmd.optString("token",""));
                            for(int n=0;n<ids.size();n++)
                                muse.submit(ids.get(n),batch,text,files,accounts.getJSONObject(n).optString("ticket",""));
                        }
                        case "wakeAll" -> {
                            openNext(ids,0,new JSONArray(),null,++generation);return;
                        }
                        case "sleepAll" -> {
                            generation++;
                            for(String target:ids)if(!muse.sending(target))sleep(target);
                        }
                        case "open" -> { if (wake(key)) showRoom(key); }
                        case "wake" -> wake(key);
                        case "sleep" -> sleep(key);
                        case "remove" -> {
                            sleep(key);
                            watched.remove(key);
                            names.remove(key);
                            alerts.forget(key);
                            removeHistory(key);
                            Set<String> deletes = pending();
                            deletes.add(key);
                            prefs.edit().putStringSet("delete",deletes).commit();
                            if (supported) cleanProfiles();
                        }
                        case "monitor" -> {
                            watched.clear();
                            watched.addAll(ids);
                            columnScrollY = 0;
                            showMonitor();
                        }
                    }
                    sync();
                } catch (JSONException ex) { toast("Data akun tidak dapat dibaca."); }
            });
        }
    }

    private Set<String> pending() {
        return new HashSet<>(prefs.getStringSet("delete",Collections.emptySet()));
    }
    private void cleanProfiles() {
        Set<String> deletes = pending();
        for (String key : new HashSet<>(deletes)) {
            try {
                ProfileStore.getInstance().deleteProfile("muse_"+key);
                deletes.remove(key);
            } catch (IllegalStateException ignored) {
                // Chromium can retain a profile until the process exits. Retry on startup.
            }
        }
        prefs.edit().putStringSet("delete",deletes).apply();
    }
    private void sync() {
        if (dashboard!=null) dashboard.evaluateJavascript(
            "window.refreshSessions && refreshSessions("+new JSONArray(sessions.keySet())+")",null);
    }
    void toast(String message) {
        Toast.makeText(this,message,Toast.LENGTH_SHORT).show();
    }
    private void record(String key,String host,boolean allowed) {
        try {
            JSONArray log = new JSONArray(prefs.getString("log","[]"));
            log.put(new JSONObject().put("key",key).put("host",host)
                    .put("allowed",allowed).put("time",System.currentTimeMillis()));
            while (log.length()>50) log.remove(0);
            prefs.edit().putString("log",log.toString()).apply();
        } catch (JSONException ignored) {}
    }
    private void removeHistory(String key) {
        JSONArray log;
        try{log=new JSONArray(prefs.getString("log","[]"));}
        catch(JSONException e){return;}
        for(int i=log.length()-1;i>=0;i--){
            JSONObject row=log.optJSONObject(i);
            if(row!=null&&key.equals(row.optString("key")))log.remove(i);
        }
        prefs.edit().putString("log",log.toString()).apply();
    }

    boolean automationAllowed(WebView v){
        return resumed && ready && autoSession && v.isShown() && hasWindowFocus() && external==null
            && v.getGlobalVisibleRect(new android.graphics.Rect());
    }
    private void openNext(List<String> ids,int index,JSONArray failed,String review,int epoch){
        if(!resumed||epoch!=generation||isDestroyed()||(review!=null&&!review.equals(activeReview)))return;
        if(index==ids.size()){
            if(review==null)event(Muse.json("kind","wakeResult","total",ids.size(),"failed",failed));
            sync();
            return;
        }
        String id=ids.get(index);
        boolean wasOpen=sessions.containsKey(id);
        if(!wake(id)){
            failed.put(id);
            if(review!=null)event(Muse.json("kind","inspection","key",id,"review",review,
                "data",Muse.json("status",memoryLow()?"limit":"blocked")));
        }else if(review!=null)muse.inspect(id,review);
        sync();
        main.postDelayed(()->openNext(ids,index+1,failed,review,epoch),wasOpen?15:420);
    }

    // Let Android report actual memory pressure before limiting extra rooms.
    private boolean memoryLow(){
        if(sessions.size()<4)return false;
        android.app.ActivityManager.MemoryInfo info=new android.app.ActivityManager.MemoryInfo();
        getSystemService(android.app.ActivityManager.class).getMemoryInfo(info);
        return info.lowMemory;
    }
    private boolean wake(String key) {
        if(sessions.containsKey(key))return true;
        if(memoryLow()){
            toast("Memori perangkat hampir habis. Tidurkan ruang lain dulu.");
            return false;
        }
        if (!supported) {
            toast("Perbarui Android System WebView dan Chrome untuk mengaktifkan profil terpisah.");
            return false;
        }
        WebView remote = null;
        try {
            remote=new WebView(this);
            WebViewCompat.setProfile(remote,"muse_"+key);
        } catch (RuntimeException unavailable) {
            if(remote!=null)remote.destroy();
            toast("Profil terpisah tidak tersedia. Perbarui Android System WebView.");
            return false;
        }
        configure(remote);
        remote.setWebViewClient(new SessionClient(key));
        remote.setWebChromeClient(documents.chrome());
        remote.setDownloadListener((url,agent,disposition,mime,size)->toast("Unduhan belum didukung."));
        sessions.put(key,remote);
        event(Muse.json("kind","session","key",key));
        remote.loadUrl(MUSE);
        return true;
    }

    private static final class ApprovedNav {
        final String canonicalUrl;
        final long expiresAt;
        final AtomicBoolean interceptUsed = new AtomicBoolean(false);
        ApprovedNav(String canonicalUrl, long expiresAt) {
            this.canonicalUrl = canonicalUrl;
            this.expiresAt = expiresAt;
        }
    }

    private static final class BlockedNav {
        final String marker;
        final long expiresAt;
        BlockedNav(String marker, long expiresAt) {
            this.marker = marker;
            this.expiresAt = expiresAt;
        }
    }

    private static WebResourceResponse blockedResponse() {
        return new WebResourceResponse("text/plain", "UTF-8", 403, "Blocked",
                Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }

    private static NavigationPolicy.Decision decideUri(boolean isMainFrame, Uri uri) {
        if (uri == null) {
            return isMainFrame ? NavigationPolicy.Decision.BLOCK_INSECURE : NavigationPolicy.Decision.BLOCK_SILENT;
        }
        return NavigationPolicy.decide(
                isMainFrame, uri.getScheme(), uri.getAuthority(), uri.getHost(),
                uri.getUserInfo(), uri.getEncodedSchemeSpecificPart());
    }

    private static String canonicalUrl(Uri uri) {
        if (uri == null) return null;
        return NavigationPolicy.canonicalUrl(
                uri.getScheme(), uri.getAuthority(), uri.getEncodedPath(), uri.getEncodedQuery());
    }

    private static String hostLabel(Uri uri) {
        if (uri == null) return "tautan tidak valid";
        return NavigationPolicy.hostLabel(
                uri.getScheme(), uri.getHost(), uri.getPort(), uri.getUserInfo());
    }

    private final class SessionClient extends WebViewClient {
        final String key;
        private volatile ApprovedNav approved;
        private volatile BlockedNav lastBlocked;
        SessionClient(String key) { this.key=key; }

        private void handleExternalMainFrame(WebView view, Uri uri, String method,
                                             boolean hasGesture, boolean isRedirect,
                                             boolean recordWhenBusy) {
            if (isDestroyed() || isFinishing() || sessions.get(key) != view) return;
            String host = hostLabel(uri);
            if (!resumed || external != null) {
                if (recordWhenBusy) record(key, host, false);
                return;
            }
            if (!view.isShown() || (!hasGesture && !isRedirect)) {
                record(key, host, false);
                toast("Navigasi eksternal diblokir. Lihat Persetujuan.");
                return;
            }
            String accountName = names.get(key);
            if (accountName == null) accountName = "Akun";
            boolean nonGet = method != null && !"GET".equalsIgnoreCase(method);
            // WebView does not expose POST bodies in shouldInterceptRequest, so tapping
            // 'Buka' intentionally opens the destination URL with GET only.
            String message = nonGet
                ? accountName + " ingin mengirim formulir (POST) ke " + host
                    + " dalam sesi akun ini. Jika dibuka, hanya alamat tujuan yang dimuat dengan GET tanpa mengirim data formulir."
                : accountName + " ingin membuka " + host + " dalam sesi akun ini.";
            AlertDialog prompt = new AlertDialog.Builder(MainActivity.this)
                .setTitle("Buka situs lain?")
                .setMessage(message)
                .setNegativeButton("Tolak",(d,n)->record(key,host,false))
                .setOnCancelListener(d->record(key,host,false))
                .setPositiveButton("Buka",(d,n)->{
                    if (sessions.get(key)==view && resumed && view.isShown()) {
                        String canonical = canonicalUrl(uri);
                        approved = canonical == null ? null
                            : new ApprovedNav(canonical, SystemClock.uptimeMillis() + 15000L);
                        lastBlocked = null;
                        record(key,host,true);
                        view.loadUrl(uri.toString());
                    }
                }).create();
            applyScreenPrivacy(prompt.getWindow());
            external=prompt;
            prompt.setOnDismissListener(d->{if(external==prompt)external=null;});
            prompt.show();
        }

        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
            if (req == null) return true;
            Uri uri = req.getUrl();
            NavigationPolicy.Decision decision = decideUri(req.isForMainFrame(), uri);
            if (decision == NavigationPolicy.Decision.ALLOW) return false;
            // Explicit subframe policy: HTTPS subframes (auth/captcha) and local
            // data/blob/about:blank subframes pass via ALLOW above; other non-HTTPS
            // schemes (http, file, javascript, intent, etc.) and userinfo subframes
            // are blocked silently without dialog.
            if (decision != NavigationPolicy.Decision.BLOCK_EXTERNAL) return true;
            handleExternalMainFrame(view, uri, req.getMethod(), req.hasGesture(), req.isRedirect(), false);
            return true;
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
            if (req == null || req.getUrl() == null) return blockedResponse();
            Uri uri = req.getUrl();
            boolean mainFrame = req.isForMainFrame();
            NavigationPolicy.Decision decision = decideUri(mainFrame, uri);
            if (decision == NavigationPolicy.Decision.ALLOW) return null;
            if (!mainFrame) {
                // Explicit subframe/subresource policy: HTTPS subresources (images, scripts,
                // CSS, fetch/XHR), HTTPS auth/captcha subframes, and data/blob/about:blank
                // pass via ALLOW above; other non-HTTPS schemes (http, file, javascript,
                // intent, etc.) and userinfo requests are silently blocked without dialog.
                return blockedResponse();
            }
            String method = req.getMethod();
            String canonical = canonicalUrl(uri);
            if (decision == NavigationPolicy.Decision.BLOCK_EXTERNAL) {
                ApprovedNav nav = approved;
                if (nav != null
                    && NavigationPolicy.isApprovedMatch(
                        nav.canonicalUrl, canonical, method,
                        SystemClock.uptimeMillis() > nav.expiresAt)
                    && nav.interceptUsed.compareAndSet(false, true)) {
                    return null;
                }
            }
            boolean hasGesture = req.hasGesture();
            boolean isRedirect = req.isRedirect();
            String marker = canonical != null ? canonical : uri.toString();
            lastBlocked = new BlockedNav(marker, SystemClock.uptimeMillis() + 2000L);
            // Callback runs on a non-UI thread: only post UI work to main and never touch view here.
            main.post(() -> {
                if (isDestroyed() || isFinishing() || sessions.get(key) != view) return;
                if (decision == NavigationPolicy.Decision.BLOCK_EXTERNAL) {
                    handleExternalMainFrame(view, uri, method, hasGesture, isRedirect, true);
                } else {
                    record(key, hostLabel(uri), false);
                    if (resumed && view.isShown()) {
                        toast("Navigasi eksternal diblokir. Lihat Persetujuan.");
                    }
                }
            });
            return blockedResponse();
        }

        @Override public void onPageStarted(WebView v,String url,android.graphics.Bitmap icon) {
            documents.cancel(v);
            muse.navigation(key);
            if (url == null || "about:blank".equals(url)) {
                approved = null;
                setAddress(key, url);
                return;
            }
            Uri uri = Uri.parse(url);
            NavigationPolicy.Decision decision = decideUri(true, uri);
            if (decision == NavigationPolicy.Decision.ALLOW) {
                approved = null;
                lastBlocked = null;
                setAddress(key, url);
                return;
            }
            String canonical = canonicalUrl(uri);
            ApprovedNav nav = approved;
            approved = null;
            if (decision == NavigationPolicy.Decision.BLOCK_EXTERNAL
                && nav != null
                && NavigationPolicy.isApprovedMatch(
                    nav.canonicalUrl, canonical, "GET",
                    SystemClock.uptimeMillis() > nav.expiresAt)) {
                lastBlocked = null;
                setAddress(key, url);
                return;
            }
            // Guard against main-frame redirects to untrusted destinations that bypassed
            // shouldInterceptRequest (which only runs for the initial URL of a redirect).
            v.stopLoading();
            setAddress(key, v.getUrl());
            if (sessions.get(key) != v) return;
            BlockedNav recent = lastBlocked;
            String marker = canonical != null ? canonical : url;
            if (recent != null && marker.equals(recent.marker)
                && SystemClock.uptimeMillis() <= recent.expiresAt) {
                lastBlocked = null;
                return;
            }
            lastBlocked = null;
            if (decision == NavigationPolicy.Decision.BLOCK_EXTERNAL) {
                handleExternalMainFrame(v, uri, "GET", false, true, true);
            } else {
                record(key, hostLabel(uri), false);
                if (resumed && v.isShown()) {
                    toast("Navigasi eksternal diblokir. Lihat Persetujuan.");
                }
            }
        }
        @Override public void onPageFinished(WebView v,String url) {
            setAddress(key,url);
            if (sessions.get(key)==v) {
                muse.install(v);
                flush(v);
            }
        }
        @Override public void onReceivedError(WebView v,WebResourceRequest req,WebResourceError err) {
            if (req.isForMainFrame()) {
                approved = null;
                if (v.isShown()) toast("Gagal memuat halaman. Periksa jaringan lalu muat ulang.");
            }
        }
        @Override public boolean onRenderProcessGone(WebView v,RenderProcessGoneDetail detail) {
            if (sessions.remove(key,v)) {
                documents.cancel(v);
                muse.detach(key);
                detach(v);
                v.destroy();
                toDashboard();
                toast("Sesi dihentikan Android. Buka kembali akun untuk melanjutkan.");
            }
            return true;
        }
    }

    private void flush(WebView v) {
        WebViewCompat.getProfile(v).getCookieManager().flush();
    }
    private void sleep(String key) {
        WebView v=sessions.remove(key);
        if (v==null) return;
        documents.cancel(v);
        muse.detach(key);
        flush(v);
        detach(v);
        v.stopLoading();
        v.destroy();
    }
    private void detach(View v) {
        if (v.getParent() instanceof ViewGroup parent) parent.removeView(v);
    }
    private int dp(int n) { return Math.round(n*getResources().getDisplayMetrics().density); }
    private LinearLayout box(boolean vertical) {
        LinearLayout layout=new LinearLayout(this);
        layout.setOrientation(vertical?LinearLayout.VERTICAL:LinearLayout.HORIZONTAL);
        layout.setGravity(Gravity.CENTER_VERTICAL);
        return layout;
    }
    private void grow(LinearLayout parent,View child) {
        boolean vertical=parent.getOrientation()==LinearLayout.VERTICAL;
        parent.addView(child,new LinearLayout.LayoutParams(vertical?-1:0,vertical?0:-1,1f));
    }
    private TextView label(String text,int size,int color) {
        TextView t=new TextView(this);
        t.setText(text); t.setTextSize(size); t.setTextColor(color);
        t.setSingleLine(); t.setEllipsize(TextUtils.TruncateAt.END);
        t.setGravity(Gravity.CENTER_VERTICAL); t.setPadding(dp(8),0,dp(8),0);
        return t;
    }
    private TextView action(String text,String description,Runnable fn) {
        TextView t=label(text,15,PURPLE);
        t.setContentDescription(description);
        t.setMinWidth(dp(44)); t.setMinHeight(dp(48));
        t.setGravity(Gravity.CENTER); t.setTypeface(null,1);
        t.setBackgroundResource(android.R.drawable.list_selector_background);
        t.setOnClickListener(v->fn.run());
        return t;
    }
    private void clearBoard() {
        monitorScroll = null;
        for (WebView v:sessions.values()) detach(v);
        if (board!=null) root.removeView(board);
        board=null;
        addresses.clear();
    }
    private void toDashboard() {
        clearBoard();
        current=null;
        overview=false;
        dashboard.setVisibility(View.VISIBLE);
        dashboard.requestFocus();
        sync();
    }
    private LinearLayout startBoard(String title) {
        clearBoard();
        dashboard.setVisibility(View.GONE);
        board=box(true);
        root.addView(board);
        LinearLayout bar=box(false);
        bar.setPadding(dp(3),0,dp(3),0);
        bar.addView(action("←","Kembali",this::leaveRoom));
        TextView heading=label(title,16,INK);
        if (overview && current == null) {
            heading.setAutoSizeTextTypeUniformWithConfiguration(11, 16, 1, TypedValue.COMPLEX_UNIT_SP);
        }
        heading.setTypeface(null,1);
        grow(bar,heading);
        board.addView(bar,-1,dp(52));
        return bar;
    }
    private void setAddress(String key,String url) {
        TextView address=addresses.get(key);
        if (address==null) return;
        String host=url==null?null:Uri.parse(url).getHost();
        address.setText(host==null?"Memuat…":host);
    }
    private void showRoom(String key) {
        WebView v=sessions.get(key);
        if (v==null) return;
        current=key;
        LinearLayout bar=startBoard(names.get(key));
        bar.addView(action("↻","Muat ulang",v::reload));
        bar.addView(action("Tidur","Tidurkan akun",()->{sleep(key);leaveRoom();}));
        LinearLayout info=box(false);
        info.setBackgroundColor(0xffefedff);
        TextView address=label("",13,INK);
        addresses.put(key,address);
        setAddress(key,v.getUrl());
        grow(info,address);
        info.addView(action("Muse","Beranda Muse",()->v.loadUrl(MUSE)));
        board.addView(info,-1,dp(44));
        grow(board,v);
        v.requestFocus();
    }
    private void leaveRoom() {
        if (current!=null && overview) showMonitor();
        else toDashboard();
    }

    // Scale the container only. Android maps touch coordinates through this
    // transform and the WebView returns to normal size when moved to a room.
    private static final class MonitorPanel extends ViewGroup {
        private final FrameLayout page;

        MonitorPanel(WebView session) {
            super(session.getContext());
            page = new FrameLayout(getContext());
            page.setPivotX(0);
            page.setPivotY(0);
            page.addView(session, LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT);
            addView(page);
        }

        @Override protected void onMeasure(int widthSpec, int heightSpec) {
            int w = MeasureSpec.getSize(widthSpec);
            int h = MeasureSpec.getSize(heightSpec);
            setMeasuredDimension(w, h);
            MonitorViewport viewport = MonitorViewport.fit(w, h, getResources().getDisplayMetrics().density);
            page.measure(MeasureSpec.makeMeasureSpec(viewport.width, MeasureSpec.EXACTLY),
                         MeasureSpec.makeMeasureSpec(viewport.height, MeasureSpec.EXACTLY));
            page.setScaleX(viewport.scale);
            page.setScaleY(viewport.scale);
        }

        @Override protected void onLayout(boolean changed, int l, int t, int r, int b) {
            page.layout(0, 0, page.getMeasuredWidth(), page.getMeasuredHeight());
        }

        @Override public boolean dispatchTouchEvent(MotionEvent event) {
            // Keep a gesture that starts in the chat with that chat. Dragging
            // a native header instead scrolls the column between accounts.
            if (event.getActionMasked() == MotionEvent.ACTION_DOWN) {
                requestDisallowInterceptTouchEvent(true);
            }
            return super.dispatchTouchEvent(event);
        }
    }

    private LinearLayout monitorCell(String key) {
        WebView session = sessions.get(key);
        String name = names.get(key);
        LinearLayout cell = box(true);
        cell.setPadding(dp(2), dp(2), dp(2), dp(2));
        cell.setBackgroundColor(0xffefedff);
        LinearLayout top = box(false);
        LinearLayout heading = box(true);
        heading.setGravity(Gravity.CENTER_VERTICAL);
        heading.setContentDescription("Perbesar " + name);
        heading.setBackgroundResource(android.R.drawable.list_selector_background);
        heading.setOnClickListener(view -> {
            if (wake(key)) showRoom(key);
        });
        TextView title = label(name, 13, PURPLE);
        title.setAutoSizeTextTypeUniformWithConfiguration(10, 13, 1, TypedValue.COMPLEX_UNIT_SP);
        title.setTypeface(null, 1);
        heading.addView(title, -1, -2);
        if (session != null) {
            TextView host = label("", 10, INK);
            addresses.put(key, host);
            setAddress(key, session.getUrl());
            heading.addView(host, -1, -2);
        }
        grow(top, heading);
        if (session != null) top.addView(action("↻", "Muat ulang " + name, session::reload));
        cell.addView(top, -1, dp(44));
        if (session == null) {
            grow(cell, action("Bangunkan", "Bangunkan " + name, () -> {
                if (wake(key)) showMonitor();
            }));
        } else {
            grow(cell, new MonitorPanel(session));
        }
        return cell;
    }

    private void chooseAccounts() {
        toDashboard();
        dashboard.evaluateJavascript("if (!document.querySelector('dialog').open) pickAccounts()", null);
    }

    private void showColumn() {
        if (watched.size() == 1) {
            grow(board, monitorCell(watched.get(0)));
            return;
        }
        TextView hint = label("Geser bilah nama akun untuk menggulir daftar.", 12, INK);
        hint.setGravity(Gravity.CENTER);
        hint.setBackgroundColor(0xfff8f9fd);
        board.addView(hint, -1, dp(28));
        LinearLayout list = box(true);
        for (String key : watched) list.addView(monitorCell(key), -1, dp(420));
        ScrollView scroll = new ScrollView(this) {
            @Override protected void onMeasure(int widthSpec, int heightSpec) {
                int height = MeasureSpec.getSize(heightSpec);
                int panelHeight = Math.min(height, Math.max(dp(420), Math.round(height * 0.74f)));
                for (int i = 0; i < list.getChildCount(); i++) {
                    View child = list.getChildAt(i);
                    if (child.getLayoutParams().height != panelHeight) {
                        child.getLayoutParams().height = panelHeight;
                        child.forceLayout();
                        list.forceLayout();
                    }
                }
                super.onMeasure(widthSpec, heightSpec);
            }
        };
        monitorScroll = scroll;
        scroll.setOnScrollChangeListener((view, x, y, oldX, oldY) -> {
            if (view == monitorScroll) columnScrollY = y;
        });
        scroll.addView(list, -1, -2);
        grow(board, scroll);
        int restoreY = columnScrollY;
        scroll.addOnLayoutChangeListener(new View.OnLayoutChangeListener() {
            @Override public void onLayoutChange(View v, int l, int t, int r, int b,
                                                 int oldL, int oldT, int oldR, int oldB) {
                scroll.removeOnLayoutChangeListener(this);
                scroll.scrollTo(0, restoreY);
            }
        });
    }

    private void showMonitor() {
        overview=true;
        current=null;
        LinearLayout bar=startBoard("Mode Pantau");
        boolean column = prefs.getBoolean(COLUMN_MODE, false);
        TextView layout = action(column ? "Grid" : "1 Kolom",
            column ? "Beralih ke grid" : "Beralih ke satu kolom", () -> {
                prefs.edit().putBoolean(COLUMN_MODE, !column).apply();
                showMonitor();
            });
        layout.setTextSize(13);
        bar.addView(layout);
        TextView picker = action("Pilih akun", "Pilih akun", this::chooseAccounts);
        picker.setTextSize(13);
        bar.addView(picker);
        if (column) {
            showColumn();
            return;
        }
        boolean wide=getResources().getConfiguration().orientation==Configuration.ORIENTATION_LANDSCAPE;
        int columns=(wide||watched.size()>2)?2:1;
        LinearLayout row=null;
        for (int i=0;i<watched.size();i++) {
            if (i%columns==0) { row=box(false); grow(board,row); }
            grow(row,monitorCell(watched.get(i)));
        }
        if (watched.size() == 3) {
            TextView empty = action("＋ Pilih akun", "Pilih akun keempat", this::chooseAccounts);
            empty.setBackgroundColor(0xfff8f9fd);
            grow(row, empty);
        }
    }
    @Override public void onConfigurationChanged(Configuration config) {
        super.onConfigurationChanged(config);
        if (overview && current==null) showMonitor();
    }
    @Override public void onBackPressed() {
        if (board!=null) {
            WebView v=sessions.get(current);
            if (v!=null && v.canGoBack()) v.goBack();
            else leaveRoom();
        } else dashboard.evaluateJavascript("window.goBack && goBack()",value->{
            if (!"true".equals(value)) moveTaskToBack(true);
        });
    }
    @Override public void onPause() {
        resumed=false;
        activeReview=null;
        generation++;
        muse.pause();
        if(ready)event(Muse.json("kind","suspended"));
        if(dashboard!=null)dashboard.onPause();
        for (WebView v:sessions.values()) { flush(v); v.onPause(); }
        super.onPause();
    }
    @Override public void onResume() {
        super.onResume();
        resumed=true;
        if(dashboard!=null)dashboard.onResume();
        if(ready)muse.resume();
        if (ready) {
            alerts.refresh();
            dashboard.evaluateJavascript("window.paintSky && paintSky()",null);
        }
        for (WebView v:sessions.values()) v.onResume();
    }
    @Override public void onDestroy() {
        ready=false;
        main.removeCallbacksAndMessages(null);
        if(external!=null)external.dismiss();
        muse.close();
        documents.close();
        clearBoard();
        for (String key:new ArrayList<>(sessions.keySet())) sleep(key);
        if (dashboard!=null) { detach(dashboard); dashboard.destroy(); dashboard=null; }
        super.onDestroy();
    }
}

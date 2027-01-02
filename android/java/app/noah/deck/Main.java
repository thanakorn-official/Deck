package app.noah.deck;

import android.annotation.TargetApi;
import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.Insets;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.io.IOException;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Deck's panel without a browser: no address bar, no word about missing internet, and it finds the PC by
 * itself. Over the cable the PC is at this phone's own localhost, which `adb reverse` leads to Deck. A
 * Wi-Fi address comes from Deck as well, when it opens this app, and is used while there is no cable.
 */
public final class Main extends Activity {
    private static final int PORT = 8765;
    private static final int PATIENCE = 1500;
    /** Asked more and more seldom, since every try over the cable costs the PC something while nobody listens. */
    private static final int AGAIN = 1500;
    private static final int SELDOM = 6000;

    private WebView web;
    private FrameLayout all;
    private View waiting;
    private TextView title;
    private TextView hint;
    private SharedPreferences kept;
    /** Goes up to end the search that runs. */
    private volatile int search;
    /** The navigation buttons stay, and the panel ends where they begin. */
    private boolean buttons;
    private AudioTrack bell;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        kept = getSharedPreferences("deck", MODE_PRIVATE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= 28) {
            getWindow().getAttributes().layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        }
        all = new FrameLayout(this);
        web = new WebView(this);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        // An alarm rings without a tap before it.
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setTextZoom(100);
        web.addJavascriptInterface(new Page(), "DeckApp");
        web.setWebViewClient(new Client());
        all.addView(web);
        waiting = waiting();
        all.addView(waiting);
        paint();
        setContentView(all);
        if (Build.VERSION.SDK_INT >= 30) leaveRoomForButtons();
        take(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        take(intent);
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        if (waiting.getVisibility() == View.VISIBLE) seek(null);
    }

    @Override
    protected void onPause() {
        super.onPause();
        web.onPause();
        search++;
    }

    @Override
    protected void onDestroy() {
        search++;
        synchronized (this) {
            if (bell != null) bell.release();
            bell = null;
        }
        web.destroy();
        super.onDestroy();
    }

    @Override
    public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        // The bars come back when another window was in front.
        if (focused) hideBars();
    }

    @Override
    public void onConfigurationChanged(Configuration now) {
        super.onConfigurationChanged(now);
        paint();
    }

    /**
     * Tablets have their navigation buttons in a taskbar. Some go on drawing it over the panel after it was
     * hidden, and tell the app that it is gone. So there it stays, and never lies on a tile. Phones, and
     * tablets that are swiped instead, give the panel the whole screen.
     */
    @TargetApi(30)
    private void leaveRoomForButtons() {
        getWindow().setDecorFitsSystemWindows(false);
        all.setOnApplyWindowInsetsListener((view, insets) -> {
            Insets bar = insets.getInsetsIgnoringVisibility(WindowInsets.Type.navigationBars());
            // Nothing in the bar can be tapped when the device is swiped.
            Insets taps = insets.getInsetsIgnoringVisibility(WindowInsets.Type.tappableElement());
            boolean tablet = getResources().getConfiguration().smallestScreenWidthDp >= 600;
            boolean now = tablet && taps.left + taps.right + taps.bottom > 0;
            if (now != buttons) {
                buttons = now;
                hideBars();
            }
            if (!now) bar = Insets.NONE;
            view.setPadding(bar.left, 0, bar.right, bar.bottom);
            return insets.inset(bar.left, 0, bar.right, bar.bottom);
        });
    }

    @SuppressWarnings("deprecation")
    private void hideBars() {
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController bars = getWindow().getInsetsController();
            if (bars == null) return;
            bars.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            bars.hide(buttons ? WindowInsets.Type.statusBars() : WindowInsets.Type.systemBars());
            if (buttons) bars.show(WindowInsets.Type.navigationBars());
            return;
        }
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
    }

    /** As the device has it, unless the panel was told otherwise. */
    private boolean dark() {
        String theme = kept.getString("theme", "auto");
        if (!"auto".equals(theme)) return "dark".equals(theme);
        int night = getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        return night == Configuration.UI_MODE_NIGHT_YES;
    }

    /** In the colours of the panel: packages/ui/tokens.css in NOAH. */
    private void paint() {
        int ground = Color.parseColor(dark() ? "#121314" : "#eff1f3");
        for (View view : new View[] {all, web, waiting}) view.setBackgroundColor(ground);
        title.setTextColor(Color.parseColor(dark() ? "#f2f3f4" : "#17191c"));
        hint.setTextColor(Color.parseColor(dark() ? "#b4bac1" : "#4d535a"));
    }

    private View waiting() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        int dp = Math.round(getResources().getDisplayMetrics().density);
        box.setPadding(32 * dp, 0, 32 * dp, 0);
        ImageView moai = new ImageView(this);
        moai.setImageResource(R.drawable.moai);
        box.addView(moai, new LinearLayout.LayoutParams(150 * dp, 150 * dp));
        title = line(R.string.seeking, 24, dp);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        hint = line(R.string.hint, 16, dp);
        box.addView(title);
        box.addView(hint);
        return box;
    }

    private TextView line(int words, int size, int dp) {
        TextView text = new TextView(this);
        text.setText(words);
        text.setTextSize(size);
        text.setGravity(Gravity.CENTER);
        text.setMaxWidth(420 * dp);
        text.setPadding(0, 10 * dp, 0, 0);
        return text;
    }

    /** Deck says its port, and may bring a Wi-Fi address with a code that lets this phone in once. */
    private void take(Intent intent) {
        int port = intent == null ? 0 : intent.getIntExtra("port", 0);
        if (port > 0 && port < 65536) kept.edit().putInt("port", port).apply();
        String wifi = intent == null ? null : intent.getStringExtra("wifi");
        seek(wifi != null && isPrivate(wifi) ? wifi : null);
    }

    /** Only http to an address of a home or office network: any app can start this one. */
    private static boolean isPrivate(String address) {
        Uri uri = Uri.parse(address);
        String host = uri.getHost();
        if (!"http".equals(uri.getScheme()) || host == null) return false;
        return host.matches("(10\\.\\d{1,3}|192\\.168|172\\.(1[6-9]|2\\d|3[01])|169\\.254)(\\.\\d{1,3}){2}");
    }

    private String cable() {
        return "http://127.0.0.1:" + kept.getInt("port", PORT) + "/";
    }

    private static String base(String address) {
        Uri uri = Uri.parse(address);
        return "http://" + uri.getHost() + ":" + uri.getPort() + "/";
    }

    /** Asks each address again and again until one answers, and shows it. */
    private void seek(final String invitation) {
        final int mine = ++search;
        new Thread(() -> {
            if (invitation != null) join(invitation);
            int pause = AGAIN;
            while (search == mine) {
                for (String base : new String[] {cable(), kept.getString("wifi", null)}) {
                    if (base == null || search != mine || !answers(base)) continue;
                    runOnUiThread(() -> {
                        if (search == mine) open(base);
                    });
                    return;
                }
                try {
                    Thread.sleep(pause);
                    pause = Math.min(SELDOM, pause * 3 / 2);
                } catch (InterruptedException stop) {
                    return;
                }
            }
        }, "seek").start();
    }

    private void open(String base) {
        search++;
        web.loadUrl(base);
    }

    private static HttpURLConnection ask(String address) throws IOException {
        HttpURLConnection ask = (HttpURLConnection) new URL(address).openConnection();
        ask.setConnectTimeout(PATIENCE);
        ask.setReadTimeout(PATIENCE);
        ask.setUseCaches(false);
        return ask;
    }

    private static boolean answers(String base) {
        try {
            HttpURLConnection ask = ask(base + "api/layout");
            String cookie = CookieManager.getInstance().getCookie(base);
            if (cookie != null) ask.setRequestProperty("Cookie", cookie);
            try {
                return ask.getResponseCode() == 200;
            } finally {
                ask.disconnect();
            }
        } catch (IOException away) {
            return false;
        }
    }

    /** Pairs over Wi-Fi with the code after the #, unless this phone is let in already. */
    private void join(String invitation) {
        String base = base(invitation);
        String code = Uri.parse(invitation).getFragment();
        if (answers(base)) {
            kept.edit().putString("wifi", base).apply();
            return;
        }
        if (code == null) return;
        try {
            HttpURLConnection ask = ask(base + "api/pair");
            try {
                ask.setDoOutput(true);
                ask.setRequestProperty("Content-Type", "application/json");
                ask.setRequestProperty("X-Deck", "1");
                byte[] body = new JSONObject().put("code", code).put("name", Build.MODEL)
                        .toString().getBytes(StandardCharsets.UTF_8);
                try (OutputStream out = ask.getOutputStream()) {
                    out.write(body);
                }
                String cookie = ask.getHeaderField("Set-Cookie");
                if (ask.getResponseCode() == 204 && cookie != null) {
                    CookieManager.getInstance().setCookie(base, cookie);
                    CookieManager.getInstance().flush();
                    kept.edit().putString("wifi", base).apply();
                }
            } finally {
                ask.disconnect();
            }
        } catch (IOException | JSONException away) {
            // The cable still works.
        }
    }

    private static final int RATE = 22050;

    /** Three short tones in a row, as loud as the alarm clock of this device: the music may be off at night. */
    private synchronized void ringOnce() {
        if (isDestroyed()) return;
        if (bell == null) {
            short[] sound = new short[(int) (RATE * 1.3)];
            for (int tone = 0; tone < 3; tone++) {
                int from = (int) (RATE * 0.45 * tone);
                int length = (int) (RATE * 0.35);
                for (int i = 0; i < length; i++) {
                    double at = (double) i / RATE;
                    // It starts softly, which takes the click out of it, and fades.
                    double loud = Math.min(1, at * 200) * Math.exp(-at * 9) * 0.8;
                    sound[from + i] = (short) (Math.sin(2 * Math.PI * 880 * at) * loud * Short.MAX_VALUE);
                }
            }
            AudioAttributes alarm = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
            AudioFormat format = new AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setSampleRate(RATE).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build();
            AudioTrack made = new AudioTrack(alarm, format, sound.length * 2, AudioTrack.MODE_STATIC,
                    AudioManager.AUDIO_SESSION_ID_GENERATE);
            if (made.write(sound, 0, sound.length) != sound.length) {
                made.release();
                return;
            }
            // Once it is over it holds on to nothing.
            made.setPlaybackPositionUpdateListener(new AudioTrack.OnPlaybackPositionUpdateListener() {
                @Override
                public void onMarkerReached(AudioTrack track) {
                    hush(track);
                }

                @Override
                public void onPeriodicNotification(AudioTrack track) {
                }
            }, new Handler(Looper.getMainLooper()));
            bell = made;
        } else {
            bell.stop();
            bell.reloadStaticData();
        }
        bell.setNotificationMarkerPosition(bell.getBufferSizeInFrames() - 1);
        bell.play();
    }

    private synchronized void hush(AudioTrack track) {
        if (bell == track) track.stop();
    }

    private final class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            // The panel has no links; nothing else belongs in here.
            return true;
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (!request.isForMainFrame()) return;
            waiting.setVisibility(View.VISIBLE);
            seek(null);
        }
    }

    /** What the page may ask of the app, called on a thread of the WebView's own. */
    private final class Page {
        @JavascriptInterface
        public void awake(final boolean on) {
            runOnUiThread(() -> {
                int flag = WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON;
                if (on) getWindow().addFlags(flag); else getWindow().clearFlags(flag);
            });
        }

        /** The page lost the PC: another way may work, such as Wi-Fi once the cable is out. */
        @JavascriptInterface
        public void lost() {
            runOnUiThread(() -> seek(null));
        }

        /** The panel was made light or dark, or left as the device has it: "auto". */
        @JavascriptInterface
        public void theme(final String theme) {
            runOnUiThread(() -> {
                kept.edit().putString("theme", theme).apply();
                paint();
            });
        }

        @JavascriptInterface
        public void ring() {
            try {
                ringOnce();
            } catch (RuntimeException busy) {
                // The sound of the device is taken: the panel still shows it.
            }
        }

        /** Not even an alarm clock is heard: its volume is at nothing, or nothing at all may disturb. */
        @JavascriptInterface
        public boolean silent() {
            AudioManager audio = (AudioManager) getSystemService(AUDIO_SERVICE);
            return audio != null && audio.getStreamVolume(AudioManager.STREAM_ALARM) == 0;
        }

        /** There is something to see. */
        @JavascriptInterface
        public void ready() {
            runOnUiThread(() -> waiting.setVisibility(View.GONE));
        }
    }
}

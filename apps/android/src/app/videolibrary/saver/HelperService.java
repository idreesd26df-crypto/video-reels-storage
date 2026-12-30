package app.videolibrary.saver;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.InsetDrawable;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import android.util.DisplayMetrics;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityEvent;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import java.util.Arrays;
import java.util.Random;

/**
 * The floating icon over the video apps in Sites: save, download, add the creator to Competitors, and auto scroll. You switch it on in the phone's
 * Accessibility settings, the only place Android lets an app swipe in another one. It learns which app is in front and
 * nothing else: it can't read the screen. Auto scroll starts only when you press it, stays in view, and stops when you
 * leave the app, turn the screen off or press the icon. Drop the icon on the ✕ to close it: it stays away until you bring
 * it back from the app or its Quick Settings tile.
 */
public class HelperService extends AccessibilityService {
  private static final int SWIPE_MS = 300, PURPLE = 0xFF5B4CF0, RED = 0xFFD64545;
  private final Handler ui = new Handler(Looper.getMainLooper());
  private WindowManager windows;
  private TextView icon, cross;
  private LinearLayout menu;
  private ScrollView menuBox;
  private WindowManager.LayoutParams iconAt;
  private float dp;
  private int wide, high; // the screen the icon was placed on
  private boolean running, inside; // inside: a video app is in front
  private Pace pace;
  private int left, limit, passed;
  private long ownSwipeUntil;

  static boolean isOn(Context c) {
    String on = Settings.Secure.getString(c.getContentResolver(), Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES);
    return on != null && Arrays.asList(on.split(":")).contains(c.getPackageName() + "/" + HelperService.class.getName());
  }

  private final BroadcastReceiver screenOff = new BroadcastReceiver() { @Override public void onReceive(Context c, Intent i) { stopScroll(null); } };

  /** Closed or brought back, from the ✕, the app or the tile. (Android keeps only a weak hold on it, so it is a field.) */
  private final SharedPreferences.OnSharedPreferenceChangeListener switched = new SharedPreferences.OnSharedPreferenceChangeListener() {
    @Override public void onSharedPreferenceChanged(SharedPreferences p, String what) {
      if (!"iconOff".equals(what) || windows == null) return;
      if (!p.getBoolean("iconOff", false)) { if (inside) showIcon(); return; }
      stopScroll(null);
      closeMenu();
      hideIcon();
    }
  };

  @Override protected void onServiceConnected() {
    windows = (WindowManager) getSystemService(WINDOW_SERVICE);
    dp = getResources().getDisplayMetrics().density;
    registerReceiver(screenOff, new IntentFilter(Intent.ACTION_SCREEN_OFF));
    Saver.prefs(this).registerOnSharedPreferenceChangeListener(switched);
  }

  @Override public void onAccessibilityEvent(AccessibilityEvent e) {
    if (e == null || e.getEventType() != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED || e.getPackageName() == null || windows == null) return;
    String app = e.getPackageName().toString(), what = e.getClassName() == null ? "" : e.getClassName().toString();
    if (Sites.APPS.contains(app)) { inside = true; if (!Saver.prefs(this).getBoolean("iconOff", false)) showIcon(); return; }
    // The icon and its menu are this app's too; only its full screens count as leaving
    if (app.equals(getPackageName()) && !what.endsWith("Activity")) return;
    if (app.equals("com.android.systemui") && what.toLowerCase(java.util.Locale.ROOT).contains("volume")) return;
    stopScroll(null);
    closeMenu();
    // The keyboard and the notification shade come and go over the same app
    if (app.equals("com.android.systemui") || isKeyboard(app)) return;
    inside = false;
    hideIcon();
  }

  private boolean isKeyboard(String app) {
    String k = Settings.Secure.getString(getContentResolver(), Settings.Secure.DEFAULT_INPUT_METHOD);
    return k != null && k.startsWith(app + "/");
  }

  private WindowManager.LayoutParams window(int w, int h, int flags) {
    WindowManager.LayoutParams p = new WindowManager.LayoutParams(w, h, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH | flags, PixelFormat.TRANSLUCENT);
    p.gravity = Gravity.TOP | Gravity.START;
    return p;
  }
  private static GradientDrawable round(int color, float radius) { GradientDrawable g = new GradientDrawable(); g.setColor(color); g.setCornerRadius(radius); return g; }

  private void showIcon() {
    if (icon != null) return;
    final DisplayMetrics m = getResources().getDisplayMetrics();
    final int size = (int) (48 * dp);
    wide = m.widthPixels; high = m.heightPixels;
    icon = new TextView(this);
    icon.setGravity(Gravity.CENTER);
    icon.setTextColor(0xFFFFFFFF);
    icon.setSingleLine(true);
    iconAt = window(size, size, 0);
    SharedPreferences p = Saver.prefs(this);
    iconAt.x = Math.max(0, Math.min(m.widthPixels - size, p.getInt("iconX", 0)));
    iconAt.y = Math.max(0, Math.min(m.heightPixels - size, p.getInt("iconY", m.heightPixels / 3)));
    icon.setOnTouchListener(new View.OnTouchListener() {
      private float x, y; private int fromX, fromY; private boolean moved;
      @Override public boolean onTouch(View v, MotionEvent e) {
        switch (e.getActionMasked()) {
          case MotionEvent.ACTION_OUTSIDE: touchedVideo(); return false;
          case MotionEvent.ACTION_DOWN: x = e.getRawX(); y = e.getRawY(); fromX = iconAt.x; fromY = iconAt.y; moved = false; return true;
          case MotionEvent.ACTION_MOVE:
            if (!moved && Math.hypot(e.getRawX() - x, e.getRawY() - y) < 10 * dp) return true;
            if (!moved) { moved = true; closeMenu(); wake(); showCross(); }
            iconAt.x = fromX + (int) (e.getRawX() - x); iconAt.y = fromY + (int) (e.getRawY() - y);
            windows.updateViewLayout(icon, iconAt);
            cross.setScaleX(onCross() ? 1f : 0.8f); cross.setScaleY(cross.getScaleX());
            return true;
          case MotionEvent.ACTION_CANCEL:
          case MotionEvent.ACTION_UP:
            if (!moved) { if (e.getActionMasked() == MotionEvent.ACTION_UP) v.performClick(); return true; }
            boolean drop = onCross();
            hideCross();
            if (drop) { closeIcon(); return true; }
            DisplayMetrics now = getResources().getDisplayMetrics();
            iconAt.x = iconAt.x + size / 2 < now.widthPixels / 2 ? 0 : now.widthPixels - size; // to the nearer side, out of the video's way
            iconAt.y = Math.max(0, Math.min(now.heightPixels - size, iconAt.y));
            windows.updateViewLayout(icon, iconAt);
            Saver.prefs(HelperService.this).edit().putInt("iconX", iconAt.x).putInt("iconY", iconAt.y).apply();
            return true;
          default: return true;
        }
      }
    });
    icon.setOnClickListener(new View.OnClickListener() {
      public void onClick(View v) { if (running) stopScroll("Auto scroll stopped"); else if (menu != null) closeMenu(); else openMenu(); }
    });
    // Dragged from the side of the screen it would be the phone's Back swipe, and leave the video app
    if (android.os.Build.VERSION.SDK_INT >= 29) icon.setSystemGestureExclusionRects(java.util.Collections.singletonList(new android.graphics.Rect(0, 0, size, size)));
    drawIcon();
    windows.addView(icon, iconAt);
  }

  /** Where the icon is dropped to close it: shown only while it is dragged. */
  private void showCross() {
    DisplayMetrics m = getResources().getDisplayMetrics();
    int size = (int) (72 * dp);
    cross = new TextView(this);
    cross.setText("✕");
    cross.setTextSize(TypedValue.COMPLEX_UNIT_DIP, 24);
    cross.setTextColor(0xFFFFFFFF);
    cross.setGravity(Gravity.CENTER);
    cross.setBackground(round(0xE61C1B22, size / 2f));
    cross.setContentDescription("Drop here to close the icon");
    WindowManager.LayoutParams at = window(size, size, WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE);
    at.x = (m.widthPixels - size) / 2;
    at.y = m.heightPixels - size - (int) (48 * dp);
    windows.addView(cross, at);
  }
  private boolean onCross() {
    if (cross == null) return false;
    WindowManager.LayoutParams at = (WindowManager.LayoutParams) cross.getLayoutParams();
    return Math.hypot(at.x + at.width / 2f - iconAt.x - iconAt.width / 2f, at.y + at.height / 2f - iconAt.y - iconAt.height / 2f) < 56 * dp;
  }
  private void hideCross() { if (cross != null) windows.removeView(cross); cross = null; }

  /** Until it is brought back (see `switched`). Its place stays as it was. */
  private void closeIcon() {
    Saver.prefs(this).edit().putBoolean("iconOff", true).apply();
    Toast.makeText(this, "Icon closed. Bring it back in Video Library Saver, or with its Quick Settings tile.", Toast.LENGTH_LONG).show();
  }

  /** Bright while you use it, faint three seconds later. */
  private void wake() {
    ui.removeCallbacks(faint);
    if (icon == null) return;
    icon.setAlpha(1f);
    if (!running) ui.postDelayed(faint, 3000);
  }
  private final Runnable faint = new Runnable() { public void run() { if (icon != null && !running && menu == null) icon.setAlpha(0.5f); } };

  /** The phone was turned: the icon keeps its side of the screen. */
  @Override public void onConfigurationChanged(Configuration c) {
    super.onConfigurationChanged(c);
    if (icon == null) return;
    closeMenu();
    DisplayMetrics m = getResources().getDisplayMetrics();
    int size = iconAt.width;
    iconAt.x = Math.round((float) iconAt.x / Math.max(1, wide - size) * (m.widthPixels - size));
    iconAt.y = Math.round((float) iconAt.y / Math.max(1, high - size) * (m.heightPixels - size));
    wide = m.widthPixels; high = m.heightPixels;
    windows.updateViewLayout(icon, iconAt);
  }

  private void drawIcon() {
    if (icon == null) return;
    icon.setText(running ? "■ " + left : "▶");
    icon.setTextSize(TypedValue.COMPLEX_UNIT_DIP, running ? 12 : 16); // the circle stays the same size with large text
    icon.setBackground(new InsetDrawable(round(running ? RED : PURPLE, 20 * dp), (int) (4 * dp))); // a 40 dp circle that is still easy to hit
    wake();
    icon.setContentDescription(running ? "Stop auto scroll. " + passed + " videos so far" : "Video Library menu");
  }
  private void hideIcon() { hideCross(); if (icon != null) windows.removeView(icon); icon = null; }

  private void openMenu() {
    wake();
    menu = new LinearLayout(this);
    menu.setOrientation(LinearLayout.VERTICAL);
    menu.setBackground(round(0xFF1C1B22, 16 * dp));
    int pad = (int) (8 * dp);
    menu.setPadding(pad, pad, pad, pad);
    menu.addView(item("Start auto scroll", new Runnable() { public void run() { startScroll(); } }));
    menu.addView(item("Save copied link", new Runnable() { public void run() { copied(null); } }));
    menu.addView(item("Download copied link", new Runnable() { public void run() { copied(ClipboardActivity.EXTRA_DOWNLOAD); } }));
    menu.addView(item("Add copied creator", new Runnable() { public void run() { copied(ClipboardActivity.EXTRA_COMPETITOR); } }));
    LinearLayout last = new LinearLayout(this);
    menu.addView(last);
    LinearLayout.LayoutParams half = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1);
    last.addView(item("Settings", new Runnable() { public void run() { startActivity(new Intent(HelperService.this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } }), half);
    last.addView(item("Close icon", new Runnable() { public void run() { closeIcon(); } }), half);
    TextView tip = new TextView(this);
    tip.setText("Copied: first tap Share, Copy link in the app.");
    tip.setTextColor(0xFFBDBAC9);
    tip.setTextSize(12);
    tip.setPadding(pad * 2, pad, pad * 2, pad);
    menu.addView(tip);
    menu.setOnTouchListener(new View.OnTouchListener() {
      @Override public boolean onTouch(View v, MotionEvent e) { if (e.getActionMasked() == MotionEvent.ACTION_OUTSIDE) closeMenuSoon(); return false; }
    });
    DisplayMetrics m = getResources().getDisplayMetrics();
    int width = (int) (232 * dp);
    WindowManager.LayoutParams at = window(width, WindowManager.LayoutParams.WRAP_CONTENT, 0);
    boolean leftSide = iconAt.x + 24 * dp < m.widthPixels / 2f;
    at.x = Math.max(0, Math.min(m.widthPixels - width, leftSide ? iconAt.x + (int) (52 * dp) : iconAt.x - width - (int) (8 * dp)));
    at.y = Math.max(0, Math.min(iconAt.y, m.heightPixels - (int) (320 * dp)));
    menuBox = new ScrollView(this); // large text or a phone on its side: the menu can be taller than the screen
    menuBox.addView(menu);
    windows.addView(menuBox, at);
  }
  private TextView item(String label, final Runnable then) {
    TextView t = new TextView(this);
    t.setText(label);
    t.setTextColor(0xFFFFFFFF);
    t.setTextSize(15);
    t.setGravity(Gravity.CENTER_VERTICAL);
    t.setMinHeight((int) (48 * dp));
    t.setPadding((int) (16 * dp), 0, (int) (16 * dp), 0);
    t.setOnClickListener(new View.OnClickListener() { public void onClick(View v) { closeMenu(); then.run(); } });
    return t;
  }
  /** After the icon's own press had its turn (a press on it counts as outside the menu too). */
  private void closeMenuSoon() {
    final LinearLayout was = menu;
    ui.postDelayed(new Runnable() { public void run() { if (menu == was) closeMenu(); } }, 250);
  }
  private void closeMenu() { if (menu != null) windows.removeView(menuBox); menu = null; menuBox = null; wake(); }

  /** Android lets only an app on screen read the clipboard, so a screen of ours opens for a moment. */
  private void copied(String what) {
    Intent i = new Intent(this, ClipboardActivity.class);
    if (what != null) i.putExtra(what, true);
    startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_MULTIPLE_TASK | Intent.FLAG_ACTIVITY_NO_ANIMATION));
  }

  private void startScroll() {
    SharedPreferences p = Saver.prefs(this);
    pace = new Pace(p.getString("times", Pace.DEFAULT), p.getBoolean("shuffle", false), new Random());
    limit = p.getInt("limit", 0);
    passed = 0;
    left = pace.next();
    running = true;
    keepScreenOn(true);
    drawIcon();
    ui.postDelayed(tick, 1000);
  }

  private final Runnable tick = new Runnable() {
    public void run() {
      if (!running) return;
      if (--left <= 0) {
        if (limit > 0 && passed >= limit) { stopScroll("Auto scroll stopped after " + passed + " videos"); return; }
        swipe();
        passed++;
        left = pace.next();
      }
      drawIcon();
      ui.postDelayed(this, 1000);
    }
  };

  /** One swipe up through the middle of the screen, as a finger would, to the next video. */
  private void swipe() {
    DisplayMetrics m = getResources().getDisplayMetrics();
    Path path = new Path();
    path.moveTo(m.widthPixels * 0.5f, m.heightPixels * 0.72f);
    path.lineTo(m.widthPixels * 0.5f, m.heightPixels * 0.24f);
    ownSwipeUntil = SystemClock.uptimeMillis() + SWIPE_MS + 400;
    boolean sent = dispatchGesture(new GestureDescription.Builder().addStroke(new GestureDescription.StrokeDescription(path, 0, SWIPE_MS)).build(), null, null);
    if (!sent) stopScroll("This phone didn't allow the swipe. Switch the floating icon off and on again.");
  }

  /** You touched the video yourself (liked it, paused it, went on): it gets at least three more seconds. */
  private void touchedVideo() {
    if (!running || SystemClock.uptimeMillis() < ownSwipeUntil) return;
    left = Math.max(left, 3);
    drawIcon();
  }

  private void stopScroll(String say) {
    if (!running) return;
    running = false;
    ui.removeCallbacks(tick);
    keepScreenOn(false);
    drawIcon();
    if (say != null) Toast.makeText(this, say, Toast.LENGTH_SHORT).show();
  }
  private void keepScreenOn(boolean on) {
    if (icon == null) return;
    int f = WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON;
    iconAt.flags = on ? iconAt.flags | f : iconAt.flags & ~f;
    windows.updateViewLayout(icon, iconAt);
  }

  @Override public void onInterrupt() { stopScroll(null); }
  @Override public boolean onUnbind(Intent i) {
    if (windows != null) { stopScroll(null); closeMenu(); hideIcon(); unregisterReceiver(screenOff); Saver.prefs(this).unregisterOnSharedPreferenceChangeListener(switched); windows = null; }
    return super.onUnbind(i);
  }
}

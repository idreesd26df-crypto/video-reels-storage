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
 * leave the app, turn the screen off or press the icon.
 */
public class HelperService extends AccessibilityService {
  private static final int SWIPE_MS = 300, PURPLE = 0xFF5B4CF0, RED = 0xFFD64545;
  private final Handler ui = new Handler(Looper.getMainLooper());
  private WindowManager windows;
  private TextView icon;
  private LinearLayout menu;
  private ScrollView menuBox;
  private WindowManager.LayoutParams iconAt;
  private float dp;
  private int wide, high; // the screen the icon was placed on
  private boolean running, hidden;
  private Pace pace;
  private int left, limit, passed;
  private long ownSwipeUntil;

  static boolean isOn(Context c) {
    String on = Settings.Secure.getString(c.getContentResolver(), Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES);
    return on != null && Arrays.asList(on.split(":")).contains(c.getPackageName() + "/" + HelperService.class.getName());
  }

  private final BroadcastReceiver screenOff = new BroadcastReceiver() { @Override public void onReceive(Context c, Intent i) { stopScroll(null); } };

  @Override protected void onServiceConnected() {
    windows = (WindowManager) getSystemService(WINDOW_SERVICE);
    dp = getResources().getDisplayMetrics().density;
    registerReceiver(screenOff, new IntentFilter(Intent.ACTION_SCREEN_OFF));
  }

  @Override public void onAccessibilityEvent(AccessibilityEvent e) {
    if (e == null || e.getEventType() != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED || e.getPackageName() == null || windows == null) return;
    String app = e.getPackageName().toString(), what = e.getClassName() == null ? "" : e.getClassName().toString();
    if (Sites.APPS.contains(app)) { if (!hidden) showIcon(); return; }
    // The icon and its menu are this app's too; only its full screens count as leaving
    if (app.equals(getPackageName()) && !what.endsWith("Activity")) return;
    if (app.equals("com.android.systemui") && what.toLowerCase(java.util.Locale.ROOT).contains("volume")) return;
    stopScroll(null);
    closeMenu();
    // The keyboard and the notification shade come and go over the same app
    if (app.equals("com.android.systemui") || isKeyboard(app)) return;
    hidden = false; // "Hide icon" lasts until you come back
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
    final int size = (int) (52 * dp);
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
            moved = true;
            iconAt.x = fromX + (int) (e.getRawX() - x); iconAt.y = fromY + (int) (e.getRawY() - y);
            windows.updateViewLayout(icon, iconAt);
            return true;
          case MotionEvent.ACTION_UP:
            if (!moved) { v.performClick(); return true; }
            DisplayMetrics now = getResources().getDisplayMetrics();
            iconAt.x = Math.max(0, Math.min(now.widthPixels - size, iconAt.x)); iconAt.y = Math.max(0, Math.min(now.heightPixels - size, iconAt.y));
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
    drawIcon();
    windows.addView(icon, iconAt);
  }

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
    icon.setTextSize(TypedValue.COMPLEX_UNIT_DIP, running ? 15 : 20); // the circle stays the same size with large text
    icon.setBackground(round(running ? RED : PURPLE, 26 * dp));
    icon.setAlpha(running ? 1f : 0.85f);
    icon.setContentDescription(running ? "Stop auto scroll. " + passed + " videos so far" : "Video Library menu");
  }
  private void hideIcon() { if (icon != null) windows.removeView(icon); icon = null; }

  private void openMenu() {
    menu = new LinearLayout(this);
    menu.setOrientation(LinearLayout.VERTICAL);
    menu.setBackground(round(0xFF1C1B22, 16 * dp));
    int pad = (int) (8 * dp);
    menu.setPadding(pad, pad, pad, pad);
    item("Start auto scroll", new Runnable() { public void run() { startScroll(); } });
    item("Save copied link", new Runnable() { public void run() { copied(null); } });
    item("Download copied link", new Runnable() { public void run() { copied(ClipboardActivity.EXTRA_DOWNLOAD); } });
    item("Add copied creator to Competitors", new Runnable() { public void run() { copied(ClipboardActivity.EXTRA_COMPETITOR); } });
    item("Scroll times and quality", new Runnable() { public void run() { startActivity(new Intent(HelperService.this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } });
    item("Hide icon for now", new Runnable() { public void run() { hidden = true; hideIcon(); } });
    TextView tip = new TextView(this);
    tip.setText("For a copied link: tap Share, then Copy link, in the app first.");
    tip.setTextColor(0xFFBDBAC9);
    tip.setTextSize(12);
    tip.setPadding(pad * 2, pad, pad * 2, pad);
    menu.addView(tip);
    menu.setOnTouchListener(new View.OnTouchListener() {
      @Override public boolean onTouch(View v, MotionEvent e) { if (e.getActionMasked() == MotionEvent.ACTION_OUTSIDE) closeMenuSoon(); return false; }
    });
    DisplayMetrics m = getResources().getDisplayMetrics();
    int width = (int) (250 * dp);
    WindowManager.LayoutParams at = window(width, WindowManager.LayoutParams.WRAP_CONTENT, 0);
    boolean leftSide = iconAt.x + 26 * dp < m.widthPixels / 2f;
    at.x = Math.max(0, Math.min(m.widthPixels - width, leftSide ? iconAt.x + (int) (60 * dp) : iconAt.x - width - (int) (8 * dp)));
    at.y = Math.max(0, Math.min(iconAt.y, m.heightPixels - (int) (380 * dp)));
    menuBox = new ScrollView(this); // large text or a phone on its side: the menu can be taller than the screen
    menuBox.addView(menu);
    windows.addView(menuBox, at);
  }
  private void item(String label, final Runnable then) {
    TextView t = new TextView(this);
    t.setText(label);
    t.setTextColor(0xFFFFFFFF);
    t.setTextSize(16);
    t.setGravity(Gravity.CENTER_VERTICAL);
    t.setMinHeight((int) (48 * dp));
    t.setPadding((int) (16 * dp), 0, (int) (16 * dp), 0);
    t.setOnClickListener(new View.OnClickListener() { public void onClick(View v) { closeMenu(); then.run(); } });
    menu.addView(t);
  }
  /** After the icon's own press had its turn (a press on it counts as outside the menu too). */
  private void closeMenuSoon() {
    final LinearLayout was = menu;
    ui.postDelayed(new Runnable() { public void run() { if (menu == was) closeMenu(); } }, 250);
  }
  private void closeMenu() { if (menu != null) windows.removeView(menuBox); menu = null; menuBox = null; }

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
    if (windows != null) { stopScroll(null); closeMenu(); hideIcon(); unregisterReceiver(screenOff); windows = null; }
    return super.onUnbind(i);
  }
}

package app.videolibrary.saver;

import android.app.PendingIntent;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.service.quicksettings.Tile;
import android.service.quicksettings.TileService;

/** Quick Settings tile "Floating icon": brings a closed icon back, or closes it. */
public class IconTileService extends TileService {
  @Override public void onStartListening() { draw(); }

  private void draw() {
    Tile t = getQsTile();
    if (t == null) return;
    t.setState(HelperService.isOn(this) && !Saver.prefs(this).getBoolean("iconOff", false) ? Tile.STATE_ACTIVE : Tile.STATE_INACTIVE);
    t.updateTile();
  }

  @SuppressWarnings("deprecation")
  @Override public void onClick() {
    if (HelperService.isOn(this)) {
      SharedPreferences p = Saver.prefs(this);
      p.edit().putBoolean("iconOff", !p.getBoolean("iconOff", false)).apply();
      draw();
      return;
    }
    Intent i = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); // its switch is there
    if (Build.VERSION.SDK_INT >= 34) startActivityAndCollapse(PendingIntent.getActivity(this, 1, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
    else startActivityAndCollapse(i);
  }
}

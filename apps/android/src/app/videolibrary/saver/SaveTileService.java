package app.videolibrary.saver;

import android.app.PendingIntent;
import android.content.Intent;
import android.os.Build;
import android.service.quicksettings.Tile;
import android.service.quicksettings.TileService;

/** Quick Settings tile: copy a video link anywhere, pull down, tap "Save link". */
public class SaveTileService extends TileService {
  @Override public void onStartListening() {
    Tile t = getQsTile();
    if (t == null) return;
    t.setState(Saver.configured(this) ? Tile.STATE_INACTIVE : Tile.STATE_UNAVAILABLE);
    t.updateTile();
  }

  @Override public void onClick() {
    Intent i = new Intent(this, ClipboardActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    if (Build.VERSION.SDK_INT >= 34) {
      startActivityAndCollapse(PendingIntent.getActivity(this, 0, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
    } else {
      startActivityAndCollapseLegacy(i);
    }
  }

  @SuppressWarnings("deprecation")
  private void startActivityAndCollapseLegacy(Intent i) { startActivityAndCollapse(i); }
}

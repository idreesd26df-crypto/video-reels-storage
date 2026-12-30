package app.videolibrary.saver;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;

/** One video being written to Movies/Video Library/@creator, where the phone's gallery shows it. Half a file is never left behind. */
final class VideoFileOut {
  final String place;
  private final Context c;
  private Uri uri;
  private File file;
  private OutputStream out;
  private long bytes;

  VideoFileOut(Context c, String name, String handle) throws IOException {
    this.c = c.getApplicationContext();
    String sub = VideoLink.folder(handle), dir = Environment.DIRECTORY_MOVIES + "/Video Library" + (sub.isEmpty() ? "" : "/" + sub);
    place = dir;
    if (Build.VERSION.SDK_INT >= 29) {
      ContentValues v = new ContentValues();
      v.put(MediaStore.Video.Media.DISPLAY_NAME, VideoLink.fileName(name));
      v.put(MediaStore.Video.Media.MIME_TYPE, "video/mp4");
      v.put(MediaStore.Video.Media.RELATIVE_PATH, dir);
      v.put(MediaStore.Video.Media.IS_PENDING, 1);
      ContentResolver r = this.c.getContentResolver();
      uri = r.insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, v);
      out = uri == null ? null : r.openOutputStream(uri);
    } else {
      File folder = new File(Environment.getExternalStorageDirectory(), dir);
      folder.mkdirs();
      String full = VideoLink.fileName(name), stem = full.substring(0, full.length() - 4);
      file = new File(folder, full);
      for (int n = 2; file.exists(); n++) file = new File(folder, stem + " (" + n + ").mp4");
      out = new FileOutputStream(file);
    }
    if (out == null) { drop(); throw new IOException("This phone didn't let the app write to Movies"); }
  }

  void write(byte[] b) throws IOException { out.write(b); bytes += b.length; }

  /** Finishes the file and returns the address that opens it. */
  Uri finish() throws IOException {
    out.close(); out = null;
    if (bytes < 1000) throw new IOException("The site sent an empty file");
    if (uri != null) {
      ContentValues v = new ContentValues();
      v.put(MediaStore.Video.Media.IS_PENDING, 0);
      c.getContentResolver().update(uri, v, null, null);
      return uri;
    }
    ContentValues v = new ContentValues();
    v.put(MediaStore.Video.Media.DATA, file.getPath());
    v.put(MediaStore.Video.Media.MIME_TYPE, "video/mp4");
    Uri u = c.getContentResolver().insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, v);
    MediaScannerConnection.scanFile(c, new String[] { file.getPath() }, null, null);
    return u;
  }

  void drop() {
    try { if (out != null) out.close(); } catch (IOException e) { /* removed next */ }
    out = null;
    if (uri != null) c.getContentResolver().delete(uri, null, null);
    if (file != null) file.delete();
  }
}

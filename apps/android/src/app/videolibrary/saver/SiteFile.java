package app.videolibrary.saver;

import android.content.Context;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaMuxer;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.ByteBuffer;

/**
 * Fetches the file a site's page plays, as the page's own player does: from the address the page gave, saying which page
 * it is on. No cookies are sent. Picture and sound that come apart are put together on the phone, without re-encoding.
 */
final class SiteFile {
  interface Progress { void at(int percent); boolean stopped(); }
  private static final long LIMIT = 1500000000L;
  private final String page, agent;
  private final Progress progress;

  SiteFile(String page, String agent, Progress progress) { this.page = page; this.agent = agent; this.progress = progress; }

  /** The whole video in a file of the app's own cache; the caller removes it. */
  File get(Context c, String video, String sound) throws IOException {
    File picture = File.createTempFile("video", ".mp4", c.getCacheDir()), audio = null, whole = null;
    try {
      fetch(video, picture, 0, sound == null ? 100 : 85);
      if (sound == null) { File done = picture; picture = null; return done; }
      audio = File.createTempFile("sound", ".mp4", c.getCacheDir());
      fetch(sound, audio, 85, 97);
      whole = File.createTempFile("whole", ".mp4", c.getCacheDir());
      join(picture, audio, whole);
      File done = whole; whole = null; return done;
    } finally {
      if (picture != null) picture.delete();
      if (audio != null) audio.delete();
      if (whole != null) whole.delete();
    }
  }

  private void fetch(String address, File to, int from, int until) throws IOException {
    HttpURLConnection h = null;
    try {
      String next = address;
      for (int hop = 0; ; hop++) {
        if (hop > 4 || !next.startsWith("https://")) throw new IOException("The site refused this file.");
        h = (HttpURLConnection) new URL(next).openConnection();
        h.setInstanceFollowRedirects(false);
        h.setConnectTimeout(15000);
        h.setReadTimeout(20000);
        h.setRequestProperty("User-Agent", agent);
        h.setRequestProperty("Referer", page);
        h.setRequestProperty("Accept-Encoding", "identity");
        int status = h.getResponseCode();
        String moved = h.getHeaderField("Location");
        if (status >= 300 && status < 400 && moved != null) { next = new URL(new URL(next), moved).toString().replaceFirst("^http:", "https:"); h.disconnect(); continue; }
        if (status != 200) throw new IOException("The site refused this file (" + status + ").");
        break;
      }
      String type = String.valueOf(h.getContentType());
      if (!type.matches("(?i)(video|audio)/.*|(application|binary)/octet-stream.*")) throw new IOException("The site sent a page instead of the video.");
      long total = h.getContentLengthLong(), got = 0;
      if (total > LIMIT) throw new IOException("This video is too large.");
      InputStream in = h.getInputStream();
      FileOutputStream out = new FileOutputStream(to);
      try {
        byte[] b = new byte[65536];
        int said = -1;
        for (int n; (n = in.read(b)) > 0; ) {
          if (progress.stopped()) throw new IOException("Stopped");
          out.write(b, 0, n);
          got += n;
          if (got > LIMIT) throw new IOException("This video is too large.");
          int now = total > 0 ? from + (int) (got * (until - from) / total) : from;
          if (now != said) progress.at(said = now);
        }
      } finally { out.close(); in.close(); }
      if (got == 0 || (total > 0 && got < total)) throw new IOException("The download was cut off. Try again.");
    } finally { if (h != null) h.disconnect(); }
  }

  static void join(File picture, File sound, File to) throws IOException {
    MediaExtractor v = open(picture, "video/"), a = null;
    MediaMuxer mux = null;
    try {
      a = open(sound, "audio/");
      mux = new MediaMuxer(to.getPath(), MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
      int vt = mux.addTrack(v.getTrackFormat(v.getSampleTrackIndex())), at = mux.addTrack(a.getTrackFormat(a.getSampleTrackIndex()));
      mux.start();
      copy(v, mux, vt);
      copy(a, mux, at);
      mux.stop();
    } catch (RuntimeException e) { throw new IOException("This phone couldn't put the picture and sound together."); }
    finally { v.release(); if (a != null) a.release(); if (mux != null) mux.release(); }
  }
  private static MediaExtractor open(File f, String kind) throws IOException {
    MediaExtractor x = new MediaExtractor();
    FileInputStream in = new FileInputStream(f);
    try { x.setDataSource(in.getFD()); } finally { in.close(); }
    for (int i = 0; i < x.getTrackCount(); i++) {
      String mime = x.getTrackFormat(i).getString(MediaFormat.KEY_MIME);
      if (mime != null && mime.startsWith(kind)) { x.selectTrack(i); return x; }
    }
    x.release();
    throw new IOException("The site's file has no " + (kind.startsWith("v") ? "picture" : "sound") + ".");
  }
  private static void copy(MediaExtractor from, MediaMuxer to, int track) {
    ByteBuffer b = ByteBuffer.allocate(8 << 20);
    MediaCodec.BufferInfo i = new MediaCodec.BufferInfo();
    while ((i.size = from.readSampleData(b, 0)) >= 0) {
      i.offset = 0;
      i.presentationTimeUs = from.getSampleTime();
      i.flags = (from.getSampleFlags() & MediaExtractor.SAMPLE_FLAG_SYNC) != 0 ? MediaCodec.BUFFER_FLAG_KEY_FRAME : 0;
      to.writeSampleData(track, b, i);
      from.advance();
    }
  }
}

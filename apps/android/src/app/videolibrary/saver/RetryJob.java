package app.videolibrary.saver;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.widget.Toast;

/** Sends saves kept on the phone once there is a connection again (Android runs it when the network is back). */
public class RetryJob extends JobService {
  static final int ID = 4107;

  static void schedule(Context c) {
    JobScheduler js = (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE);
    if (js == null) return;
    js.schedule(new JobInfo.Builder(ID, new ComponentName(c, RetryJob.class))
        .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
        .setBackoffCriteria(30000, JobInfo.BACKOFF_POLICY_EXPONENTIAL)
        .build());
  }

  @Override public boolean onStartJob(final JobParameters params) {
    final Context app = getApplicationContext();
    new Thread(new Runnable() {
      public void run() {
        final Outbox.Summary s = Saver.flushQueued(app);
        if (s.sent > 0 || !s.refused.isEmpty()) {
          new Handler(Looper.getMainLooper()).post(new Runnable() {
            public void run() { Toast.makeText(app, Saver.summaryText(s), Toast.LENGTH_LONG).show(); }
          });
        }
        // Some still waiting: Android tries again later with growing gaps
        jobFinished(params, s.left > 0);
      }
    }).start();
    return true;
  }

  @Override public boolean onStopJob(JobParameters params) { return true; }
}

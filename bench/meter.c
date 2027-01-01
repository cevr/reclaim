// Runs a command once and prints one JSON line: what the kernel counted for that process, read from
// its zombie before it is reaped. instructions, peak and own_cpu_us are the process alone; cpu_us and
// rss are it with every child it waited for (rss: the largest of them). Its output goes to OUTPUT,
// its standard input is empty. macOS only.
//   meter OUTPUT COMMAND [ARG...]
#include <fcntl.h>
#include <libproc.h>
#include <mach/mach_time.h>
#include <signal.h>
#include <spawn.h>
#include <stdio.h>
#include <sys/resource.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

extern char **environ;
static volatile pid_t child;

// A command that hangs must not hold the bench for ever, nor outlive it.
static void give_up(int number) {
  if (child > 1) kill(child, SIGKILL);
  _exit(number == SIGALRM ? 3 : 1);
}

static int refuse(const char *why) {
  fprintf(stderr, "meter: %s\n", why);
  return 1;
}

int main(int argc, char **argv) {
  if (argc < 3) return refuse("usage: meter OUTPUT COMMAND [ARG...]");
  signal(SIGALRM, give_up);
  signal(SIGTERM, give_up);
  signal(SIGINT, give_up);
  mach_timebase_info_data_t base;
  mach_timebase_info(&base);
  posix_spawn_file_actions_t files;
  posix_spawn_file_actions_init(&files);
  posix_spawn_file_actions_addopen(&files, 0, "/dev/null", O_RDONLY, 0);
  posix_spawn_file_actions_addopen(&files, 1, argv[1], O_WRONLY | O_CREAT | O_TRUNC, 0600);
  posix_spawn_file_actions_adddup2(&files, 1, 2);
  pid_t pid;
  uint64_t start = clock_gettime_nsec_np(CLOCK_MONOTONIC_RAW);
  if (posix_spawn(&pid, argv[2], &files, NULL, argv + 2, environ) != 0) return refuse("cannot start it");
  child = pid;
  alarm(120);
  siginfo_t info;
  if (waitid(P_PID, (id_t)pid, &info, WEXITED | WNOWAIT) != 0) return refuse("lost it");
  uint64_t end = clock_gettime_nsec_np(CLOCK_MONOTONIC_RAW);
  struct rusage_info_v4 seen;
  if (proc_pid_rusage(pid, RUSAGE_INFO_V4, (rusage_info_t *)&seen) != 0) return refuse("no counts");
  struct rusage used;
  int status;
  child = 0;
  wait4(pid, &status, 0, &used);
  if (!WIFEXITED(status)) return refuse("a signal ended it");
  printf("{\"exit\":%d,\"instructions\":%llu,\"peak\":%llu,\"own_cpu_us\":%llu,\"cpu_us\":%llu,\"rss\":%ld,\"wall_us\":%llu}\n",
         WEXITSTATUS(status), seen.ri_instructions, seen.ri_lifetime_max_phys_footprint,
         (seen.ri_user_time + seen.ri_system_time) * base.numer / base.denom / 1000,
         (used.ru_utime.tv_sec + used.ru_stime.tv_sec) * 1000000ull + used.ru_utime.tv_usec + used.ru_stime.tv_usec,
         used.ru_maxrss, (end - start) / 1000);
  return 0;
}

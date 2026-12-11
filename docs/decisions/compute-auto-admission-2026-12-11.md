# A published Compute version is admitted by its own release — owner decision 2026-12-11

Status: decided and implemented. It removes a manual step; it does not change
what admission checks.

## The decision

> Always admit the newest published version. (Owner, 2026-12-08.)
> Do it at release time, automatically. (Owner, 2026-12-11.)

The server refuses a computer whose Atoma Compute application version it does
not admit. Until this date the admitted versions were one environment variable,
`ATOMA_COMPUTE_APP_VERSIONS`, in the host's root-owned environment file, read
once when a process starts. Admitting a version took a person with root on the
host: back up the file, append the version, then push a revision so that an
ordinary deployment restarted the web process and started a new executor
generation.

The owner's standing order of 2026-12-08 made that step unconditional, so it
carried no judgment, only the chance of being forgotten. It was: Compute
0.5.338 was published on 2026-12-10 from a push whose own diff had nothing to do
with the application, and stayed refused for a day while the public download
already pointed at it
([record](../../records/releases/compute-0.5.338-admission-2026-12-11.md)).

After this date:

| | Before | After |
|---|---|---|
| Who admits | an operator with root on the host | the release job that published the version |
| Where it is recorded | the environment file | a row in the product store (`compute_app_admissions`) |
| When it takes effect | after the next deployment | at the server's next check |
| A release that is not admitted | passes unnoticed | fails its job |

## How it works

1. The `release` job of the Compute desktop workflow publishes a version. Its
   `admit` job then reads which version the download channel publishes for this
   run's application, and sends `admit-compute <version>` over the deployment
   key. It is a separate job because the key belongs to the `production`
   environment, which only `main` may enter; the publication job stays outside
   it. It asks the channel, not the attempt, so that running a failed admission
   again still admits: the second attempt publishes nothing.
2. The key's forced command accepts that request beside `deploy`, and nothing
   else. The root-owned activator runs the current release's operator command,
   `projects admit-compute <version> --source release`, as the service user.
3. The command writes one row. Every version check in `computeDevices.ts` reads
   the environment list or a row, so the web process and every executor on the
   store admit the version without a restart.
4. The job then polls `/api/compute/desktop/version` for up to five minutes,
   since the same revision's deployment usually restarts the server at that
   moment, and fails unless the running server announces that version.

The environment list stays. It is the deployment's own base list and the only
source for image digests, which this decision does not touch: a new worker
image is still pinned in code and admitted by hand.

An operator can run the same command on the host, and withdraw a record,
which no workflow can ask for:

```bash
npm run projects -- admit-compute 0.5.338
npm run projects -- withdraw-compute 0.5.338
```

The two host scripts involved, `/usr/local/sbin/atoma-deploy` and
`/usr/local/sbin/atoma-deploy-ssh`, are installed by hand and are not updated
by a deployment.

## What the change gives up

- **Admission is no longer a human act.** Whoever can run the release job with
  the repository's deployment key can admit a version. That key already deploys
  the server's own code to production after CI, so the boundary does not move:
  code that reaches `main` and passes CI could always decide what the server
  admits.
- **The key can record any well-formed version, without bound.** That is not
  a wider privilege than deploying the server's code, but cleaning up is an
  operator's `withdraw-compute`.
- **A rollback to a release older than this one ignores the records.** Only the
  environment list is read there.
- **A release now depends on the host being reachable.** If the admission
  request fails, the version is published and the workflow is red; running the
  failed job again, or the operator command, repairs it.

## What it does not do

It does not sign, verify or vouch for an installer. Admission says which
versions the server will work with, exactly as before.

It does not admit a worker image. A computer needs an admitted application
AND an admitted image digest, and digests stay in the environment file. A
release that bundles a new image is announced and passes the job's check while
its computers stay `version-incompatible` until the digest is added by hand and
a deployment loads it. The check proves "announced", not "can run".

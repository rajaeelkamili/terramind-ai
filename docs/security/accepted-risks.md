# Accepted security risks

Each exception to the dependency scans (`pip-audit` in GitHub Actions and in Jenkins) is listed here, with its reason
and the condition for removing it. An exception is never added for a flaw that the code can reach.

| Advisory | Package | Since | Why it is accepted | Remove when |
|---|---|---|---|---|
| [GHSA-rr9w-vmjp-9cg9](https://github.com/advisories/GHSA-rr9w-vmjp-9cg9) (CVE-2026-137940) | Pillow 13.0.0 | 22 Dec 2026 | Integer division or modulo in `ImageMath` can crash the process. Every Pillow version is affected and no fix exists yet. TerraMind never calls `ImageMath`: it only turns map tiles into PNG images (`to_png_bytes` in `data_engineering/geospatial/raster.py`). | Pillow publishes a fixed version: upgrade, then delete the `--ignore-vuln` option and this row. |

## The local Jenkins has the Docker socket

`infrastructure/devops/compose.yml` gives the local Jenkins `/var/run/docker.sock`: whoever controls a build controls
Docker, and so the PC. Every stage of the `Jenkinsfile` runs in a container (tests, scans, Terraform, image builds),
and the kind cluster is itself made of Docker containers, so the pipeline needs it.

What limits the risk:

- Jenkins only listens on `127.0.0.1:8090`, with a random admin password (`init-env.sh`) and no anonymous access.
- It only builds branches of the team's own repository (`main`, `demo-*`, `feat/devops*`): pull requests from forks of
  the public repository are never discovered, so a stranger's `Jenkinsfile` never runs.
- The GitHub webhook (`/git/notifyCommit`, through smee.io) can only ask Jenkins to look for new commits; it cannot
  start a build with other code or parameters.
- The AWS keys never reach Jenkins on the PC: the AWS stages use the key saved by `aws-demo.sh login-lab`, or the
  instance role on EC2.

Considered and not done (22 Dec 2026): Jenkins agents in Kubernetes pods, images built with Kaniko or BuildKit
rootless, no socket on the controller. It means rewriting every stage of a working pipeline, and Kaniko builds of the
1.1 GB backend image need about 2 GB more memory than the PC has next to SonarQube and the three-node cluster. That is
the target for a shared server: the EC2 Jenkins of `infrastructure/terraform/aws` and GitHub Actions already build
without a Docker socket shared with other workloads.

Remove this section when the local pipeline runs on Kubernetes agents.

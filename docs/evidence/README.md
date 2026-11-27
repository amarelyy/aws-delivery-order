# AWS Evidence

Deployment on 27 November 2026 in `us-east-1` (N. Virginia). The EC2 host is a `t3.small` running Amazon Linux 2023, provisioned through the AWS Cloud9 environment `pizza-ide` because launching EC2 directly (`ec2:RunInstances`) is denied in this lab. Tests from the laptop use the public IP `54.163.16.79`, which was valid for that session only.

No IAM instance profile is attached to the instance (`iam:PassRole` is denied in this lab). ECR access uses the temporary Learner Lab credentials (role `voclabs`).

After the evidence was collected, the Cloud9 environment and its EC2 instance were deleted and the Learner Lab session was ended.

## 1. Budget
Budget panel of the Microservices lab used for this project, before the workload ran.

![Budget before](01-budget-before.png)

Budget panel after the tests, before ending the lab. Billing data can lag by several hours.

![Budget after](21-budget-after.png)

## 2. Amazon ECR
Two private repositories, `pizza-orders-api` and `pizza-notification-services`.

![ECR repositories](02-ecr-repositories.png)

Each repository holds an image tagged `latest`. The 0 MB entry is the build attestation that buildx pushes with the image index.

![orders-api image](03-ecr-orders-api-image.png)

![notification service image](04-ecr-notification-image.png)

## 3. Compute and network
Cloud9 environment `pizza-ide`: status Ready, `t3.small`, Amazon Linux 2023.

![Cloud9 environment](05-cloud9-environment.png)

The instance is running, with status checks passed and a public IPv4 address. The other instance in the list is not part of this project's deployment.

![EC2 instance](06-ec2-instance-running.png)

Inbound rules: port 22 only from two `/27` ranges managed by Cloud9, port 80 from `0.0.0.0/0`. Ports 3000, 3002 and 5432 are not opened.

![Security group](07-security-group-inbound.png)

## 4. Containers
`orders-api`, `notification-service` and `postgres` (healthy) are up, with the two application images pulled from ECR. Only `orders-api` publishes a port (80 to 3000). `GET /health` on the host returns `ok`.

![docker compose ps](08-docker-compose-ps.png)

## 5. CRUD and status flow (from the laptop)
`GET /health` returns `ok`, `POST /orders` creates order 1 with status `pending`, and `GET /orders` lists it.

![Health, create and list](09-health-post-get.png)

`PUT` moves order 1 from `pending` to `in_progress` to `done`. Moving it back to `pending` is rejected with HTTP 400.

![Status flow and rejected transition](10-put-status-flow-and-400.png)

The `notification-service` log records both changes.

![Notification log for order 1](11-notification-log-order-1.png)

`DELETE` returns 204 and the following `GET /orders` returns an empty list.

![Delete order 1](12-delete-order-1.png)

## 6. Database not exposed
A TCP test to port 5432 on the public IP fails (`TcpTestSucceeded: False`).

![Port 5432 blocked](13-port-5432-blocked.png)

## 7. Web UI through the public IP
Orders 2 and 3 are created with curl.

![Create two orders](14-post-two-orders.png)

Both appear in the UI as pending.

![Two pending orders](15-ui-two-pending.png)

Order 2 is moved to `in_progress`, order 3 to `done`.

![Update orders 2 and 3](16-put-orders-2-and-3.png)

Done view with order 3.

![Done view](17-ui-done-view.png)

Active view with order 2 in progress.

![In progress](18-ui-in-progress.png)

## 8. Notification log and delete
The log lists every status change: orders 1 and 3 from `pending` to `in_progress` to `done`, and order 2 from `pending` to `in_progress`.

![Notification log](19-notification-log-all.png)

`DELETE /orders/2` returns 204, and the following `GET /orders` no longer lists order 2.

![Delete order 2](20-delete-order-2.png)

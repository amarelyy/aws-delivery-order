# Deployment Plan

Deploys the three containers to one EC2 instance, with images stored in Amazon ECR. Replace `<account-id>` with your 12-digit AWS account ID and `<public-ip>` with the instance's public IPv4 address.

## 1. Tools and accounts
- AWS Academy Learner Lab, region `us-east-1`
- Laptop: Docker with Compose, AWS CLI, Git, curl, a browser
- This repository

## 2. Start the lab and create ECR repositories
1. Start the Learner Lab, open the AWS console and check that the region is `us-east-1`.
2. In ECR, create two private repositories: `pizza-orders-api` and `pizza-notification-services`.

## 3. Build and push the images (laptop)
Configure the AWS CLI with the temporary credentials from the lab's **AWS Details** panel. Never commit or share them. Bash syntax (Git Bash on Windows), run from the repository root:

```bash
REGISTRY=<account-id>.dkr.ecr.us-east-1.amazonaws.com
aws ecr get-login-password --region us-east-1 | docker login --username AWS --password-stdin $REGISTRY

docker build --platform linux/amd64 -t $REGISTRY/pizza-orders-api:latest services/orders-api
docker build --platform linux/amd64 -t $REGISTRY/pizza-notification-services:latest services/notification-service

docker push $REGISTRY/pizza-orders-api:latest
docker push $REGISTRY/pizza-notification-services:latest
```

## 4. Create the EC2 host
Launching EC2 directly (`ec2:RunInstances`) was denied in this lab, so the host is created through Cloud9.

1. In AWS Cloud9, create an environment of type **EC2 instance**: name `pizza-ide`, type `t3.small`, platform Amazon Linux 2023, in LabVPC, Public Subnet1.
2. In the instance's security group, add an inbound rule for port **80** from `0.0.0.0/0`. Keep port 22 limited to the Cloud9 ranges. Do not open 3000, 3002 or 5432.

## 5. Prepare the instance (Cloud9 terminal)
1. Check Docker Compose with `docker compose version`. If it is missing, install the plugin:

```bash
sudo mkdir -p /usr/local/lib/docker/cli-plugins
sudo curl -sSL https://github.com/docker/compose/releases/latest/download/docker-compose-linux-x86_64 \
  -o /usr/local/lib/docker/cli-plugins/docker-compose
sudo chmod +x /usr/local/lib/docker/cli-plugins/docker-compose
```

2. Copy `compose.yaml` and `.env.example` from this repository into one folder, for example `~/environment/pizza`.
3. Create `.env` and edit it: set a new password in both `POSTGRES_PASSWORD` and `DATABASE_URL`, and set `ECR_REGISTRY=<account-id>.dkr.ecr.us-east-1.amazonaws.com`. Do not commit this file.

```bash
cp .env.example .env
```

4. Log in to ECR with the lab credentials:

```bash
aws ecr get-login-password --region us-east-1 | docker login --username AWS --password-stdin <account-id>.dkr.ecr.us-east-1.amazonaws.com
```

## 6. Deploy

```bash
docker compose pull
docker compose up -d --no-build
docker compose ps
curl -s localhost/health
```

Expected: three containers running (`postgres` healthy) and `ok`.

## 7. Test connectivity
From the laptop (Bash syntax):

```bash
curl -i http://<public-ip>/health
curl -i -X POST http://<public-ip>/orders -H 'Content-Type: application/json' \
  -d '{"customer_name":"Rina","pizza_name":"Margherita","quantity":2,"delivery_address":"Jl. Kaliurang 10"}'
curl -i http://<public-ip>/orders
curl -i -X PUT http://<public-ip>/orders/1 -H 'Content-Type: application/json' -d '{"status":"in_progress"}'
curl -i -X PUT http://<public-ip>/orders/1 -H 'Content-Type: application/json' -d '{"status":"done"}'
curl -i -X PUT http://<public-ip>/orders/1 -H 'Content-Type: application/json' -d '{"status":"pending"}'   # expect 400
curl -i -X DELETE http://<public-ip>/orders/1
```

- Notification log, on the instance: `docker compose logs notification-service`
- Database must be unreachable, from a Windows laptop: `Test-NetConnection <public-ip> -Port 5432` (expect `TcpTestSucceeded : False`)
- UI: open `http://<public-ip>` in a browser

## 8. Update the application
Build and push new images (step 3), then run step 6 again on the instance.

## 9. Cleanup (budget)
After collecting evidence, delete the Cloud9 environment (this also deletes its EC2 instance) and end the Learner Lab session. Delete the ECR repositories when they are no longer needed.

Results of the deployment on 27 November 2026: [AWS evidence](evidence/README.md).

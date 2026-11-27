# Design Brief: Pizza Delivery Orders

## 1. Use case
Simple Orders, implemented as a pizza delivery order system where staff can create, view, update and delete pizza orders. It has a clear CRUD workflow and can be modeled with one entity.

- **In scope:** four CRUD endpoints on Track B. A status change through `PUT` also calls the notification service.
- **Out of scope:** user authentication, payment processing and shipping. A simple web UI is included as an optional extra.

## 2. Chosen track
**Track B: EC2 + Docker + ECR.** The application runs as Docker containers on one EC2 instance (`t3.small`) with Docker Compose. Both planned services are implemented, built as Docker images, stored in Amazon ECR and pulled from ECR by the instance. PostgreSQL runs beside them in a container on a private Docker network.

## 3. Data entity: `Order`
| Field | Type | Description |
|---|---|---|
| `id` | integer | Primary key, generated automatically |
| `customer_name` | text | Name of the person placing the order |
| `pizza_name` | text | Name of the pizza, stored directly in the order |
| `delivery_address` | text | Delivery address |
| `quantity` | integer | Number of items, greater than 0 |
| `status` | text | `pending`, `in_progress` or `done`; it can only move forward |
| `created_at` | timestamp | Time the order was created |

## 4. CRUD endpoints (`orders-api`)
| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/orders` | Create an order from `customer_name`, `pizza_name`, `quantity`, `delivery_address`. It starts as `pending`. Returns 201. |
| `GET` | `/orders` | List all orders, newest first. |
| `PUT` | `/orders/{id}` | Change `status` (one step forward only, otherwise HTTP 400). `quantity` and `delivery_address` can also be changed. |
| `DELETE` | `/orders/{id}` | Delete an order. Returns 204. |

Additional endpoints: `GET /health` and `GET /` (web UI) on `orders-api`; `POST /notify` and `GET /notifications` on `notification-service` (internal only).

## 5. Architecture
![Architecture diagram](architecture-diagram.png)

| Component | Role | Reachable from |
|---|---|---|
| `orders-api` | CRUD endpoints and web UI; writes to PostgreSQL; calls `notification-service` on status changes | Internet, host port 80 to container port 3000 |
| `notification-service` | Receives `POST /notify` and keeps the latest 50 notifications in memory | Docker network only, port 3002 |
| `postgres` | Stores the orders in the volume `pgdata` | Docker network only, port 5432 |

**Data flow**
- Create or read: browser or curl sends HTTP to the public IP on port 80; `orders-api` reads or writes PostgreSQL and returns the result.
- Status update: `orders-api` checks that the status moves forward, saves it, then sends `POST /notify`. If that call fails, it logs a warning and the update still succeeds.
- Deployment: the developer builds both images and pushes them to ECR; the instance pulls them and Docker Compose starts three containers.

## 6. Network, IAM and security
- **Network:** Public Subnet1 of LabVPC, with a public IPv4 address.
- **Security group:** port 80 open to `0.0.0.0/0`; port 22 limited to the Cloud9 address ranges; ports 3000, 3002 and 5432 not opened.
- **IAM:** ECR push and pull use the temporary credentials of the Learner Lab role `voclabs`. No instance profile was configured because `iam:PassRole` is denied in this lab. In a normal account, the better practice is an instance profile with least-privilege, read-only ECR access.
- **Secrets:** database credentials are in a `.env` file on the instance, never committed. The repository only contains `.env.example`.

## 7. Why the EC2 host was provisioned through Cloud9
The assignment does not prescribe how the instance is launched. In this Learner Lab, launching from the EC2 console failed with `AccessDenied` for `ec2:RunInstances`, so the instance was created through a Cloud9 environment (`pizza-ide`). It is a real EC2 instance in the same account, with its own security group, public IP and Docker installation, so the design still follows Track B. Cloud9 changes only how the instance is created and accessed (a browser terminal).

## 8. Limitations
- Single EC2 instance in one Availability Zone: no high availability.
- PostgreSQL in a container without backups; data lives in a Docker volume on the instance.
- HTTP only: no HTTPS and no user authentication.
- Notifications are in memory and lost when the container restarts.
- Secrets are in a `.env` file and temporary lab credentials; no secrets manager.
- Cloud9 stops the instance automatically after inactivity (30 minutes by default).
- No monitoring or log collection (for example CloudWatch).

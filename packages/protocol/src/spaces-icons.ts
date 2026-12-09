// Pimi. PolyForm-Noncommercial-1.0.0.
// Shared Architecture Design Vector Icon Library for Spaces Canvas & Agent MCP Tools.
// All primitives use a canonical 24x24 viewBox so SVG DOM, Canvas2D Path2D, and the pure-TS
// server PNG rasterizer render identical crisp architecture diagrams.

export type SpaceDrawingColor = "ink" | "red" | "blue" | "green" | "amber" | "pink";

export type SpaceIconCategoryId =
  | "aws"
  | "gcp"
  | "k8s"
  | "database"
  | "queue"
  | "network"
  | "ai"
  | "infra";

export interface SpaceIconCategory {
  readonly id: SpaceIconCategoryId;
  readonly label: string;
  readonly shortLabel: string;
}

export type SpaceIconPrimitive =
  | {
      readonly kind: "path";
      readonly d: string;
      readonly fill?: "none" | "tint" | "current";
      readonly strokeWidth?: number;
    }
  | {
      readonly kind: "rect";
      readonly x: number;
      readonly y: number;
      readonly w: number;
      readonly h: number;
      readonly rx?: number;
      readonly fill?: "none" | "tint" | "current";
      readonly strokeWidth?: number;
    }
  | {
      readonly kind: "circle";
      readonly cx: number;
      readonly cy: number;
      readonly r: number;
      readonly fill?: "none" | "tint" | "current";
      readonly strokeWidth?: number;
    }
  | {
      readonly kind: "ellipse";
      readonly cx: number;
      readonly cy: number;
      readonly rx: number;
      readonly ry: number;
      readonly fill?: "none" | "tint" | "current";
      readonly strokeWidth?: number;
    }
  | {
      readonly kind: "line";
      readonly x1: number;
      readonly y1: number;
      readonly x2: number;
      readonly y2: number;
      readonly strokeWidth?: number;
    }
  | {
      readonly kind: "polyline";
      readonly points: readonly (readonly [number, number])[];
      readonly closed?: boolean;
      readonly fill?: "none" | "tint" | "current";
      readonly strokeWidth?: number;
    };

export interface SpaceIconDefinition {
  readonly id: string;
  readonly name: string;
  readonly shortLabel: string;
  readonly badge?: string;
  readonly category: SpaceIconCategoryId;
  readonly defaultColor: SpaceDrawingColor;
  readonly keywords: readonly string[];
  readonly paths: readonly SpaceIconPrimitive[];
}

export const SPACES_ICON_CATEGORIES: readonly SpaceIconCategory[] = [
  { id: "aws", label: "AWS", shortLabel: "AWS" },
  { id: "gcp", label: "Google Cloud", shortLabel: "GCP" },
  { id: "k8s", label: "Kubernetes", shortLabel: "K8s" },
  { id: "database", label: "Databases & Storage", shortLabel: "Data" },
  { id: "queue", label: "Queues & Events", shortLabel: "Queues" },
  { id: "network", label: "Network & Edge", shortLabel: "Net" },
  { id: "ai", label: "AI & ML", shortLabel: "AI" },
  { id: "infra", label: "Infra & Apps", shortLabel: "Infra" },
];

const P = (
  d: string,
  fill: "none" | "tint" | "current" = "none",
  strokeWidth?: number,
): SpaceIconPrimitive => ({ kind: "path", d, fill, ...(strokeWidth ? { strokeWidth } : {}) });

const R = (
  x: number,
  y: number,
  w: number,
  h: number,
  rx = 0,
  fill: "none" | "tint" | "current" = "none",
): SpaceIconPrimitive => ({ kind: "rect", x, y, w, h, ...(rx ? { rx } : {}), fill });

const C = (
  cx: number,
  cy: number,
  r: number,
  fill: "none" | "tint" | "current" = "none",
): SpaceIconPrimitive => ({ kind: "circle", cx, cy, r, fill });

const E = (
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  fill: "none" | "tint" | "current" = "none",
): SpaceIconPrimitive => ({ kind: "ellipse", cx, cy, rx, ry, fill });

const L = (x1: number, y1: number, x2: number, y2: number): SpaceIconPrimitive => ({
  kind: "line",
  x1,
  y1,
  x2,
  y2,
});

const POLY = (
  points: readonly (readonly [number, number])[],
  closed = false,
  fill: "none" | "tint" | "current" = "none",
): SpaceIconPrimitive => ({ kind: "polyline", points, closed, fill });

export const SPACES_ICONS: readonly SpaceIconDefinition[] = [
  // ---- AWS ----
  {
    id: "aws:lambda",
    name: "AWS Lambda",
    shortLabel: "Lambda",
    badge: "AWS",
    category: "aws",
    defaultColor: "amber",
    keywords: ["lambda", "serverless", "function", "faas", "aws compute", "handler"],
    paths: [
      R(2.5, 2.5, 19, 19, 4, "tint"),
      P("M7.5 7H10.5L16.5 17.5H18.5", "none", 2),
      P("M11.6 11.4L7.5 17.5", "none", 2),
    ],
  },
  {
    id: "aws:ec2",
    name: "AWS EC2",
    shortLabel: "EC2",
    badge: "AWS",
    category: "aws",
    defaultColor: "amber",
    keywords: ["ec2", "instance", "vm", "compute", "virtual machine", "aws server"],
    paths: [
      R(6, 6, 12, 12, 2, "tint"),
      R(9.5, 9.5, 5, 5, 1),
      L(9, 2.5, 9, 6),
      L(15, 2.5, 15, 6),
      L(9, 18, 9, 21.5),
      L(15, 18, 15, 21.5),
      L(2.5, 9, 6, 9),
      L(2.5, 15, 6, 15),
      L(18, 9, 21.5, 9),
      L(18, 15, 21.5, 15),
    ],
  },
  {
    id: "aws:s3",
    name: "AWS S3",
    shortLabel: "S3 Bucket",
    badge: "AWS",
    category: "aws",
    defaultColor: "green",
    keywords: ["s3", "bucket", "blob", "object storage", "aws storage", "files"],
    paths: [
      E(12, 6.5, 7, 2.8, "tint"),
      P("M5 6.5L6.8 18.5C7 19.9 9.3 21 12 21C14.7 21 17 19.9 17.2 18.5L19 6.5", "tint"),
      P("M7.5 12.2C9 13.3 15 13.3 16.5 12.2"),
    ],
  },
  {
    id: "aws:dynamodb",
    name: "AWS DynamoDB",
    shortLabel: "DynamoDB",
    badge: "AWS",
    category: "aws",
    defaultColor: "blue",
    keywords: ["dynamodb", "dynamo", "nosql", "aws db", "key value", "table"],
    paths: [
      E(10.5, 6, 6.5, 2.6, "tint"),
      P("M4 6V17.5C4 19 6.9 20.2 10.5 20.2C12.2 20.2 13.8 19.9 15 19.4", "tint"),
      P("M4 11.5C4 13 6.9 14.2 10.5 14.2"),
      P("M17 6V10.5"),
      P("M18.5 10.5L15 15.5H18L16 21L21 14H17.8L20 10.5Z", "tint"),
    ],
  },
  {
    id: "aws:rds",
    name: "AWS RDS",
    shortLabel: "RDS",
    badge: "AWS",
    category: "aws",
    defaultColor: "blue",
    keywords: ["rds", "aurora", "postgres", "mysql", "aws database", "relational"],
    paths: [
      E(12, 6, 7.5, 3, "tint"),
      P("M4.5 6V18C4.5 19.7 7.9 21 12 21C16.1 21 19.5 19.7 19.5 18V6", "tint"),
      P("M4.5 10.5C4.5 12.2 7.9 13.5 12 13.5C16.1 13.5 19.5 12.2 19.5 10.5"),
      P("M4.5 15C4.5 16.7 7.9 18 12 18C16.1 18 19.5 16.7 19.5 15"),
    ],
  },
  {
    id: "aws:api-gateway",
    name: "AWS API Gateway",
    shortLabel: "API GW",
    badge: "AWS",
    category: "aws",
    defaultColor: "pink",
    keywords: ["apigateway", "api gateway", "rest", "http", "endpoint", "aws api"],
    paths: [
      R(8, 3.5, 8, 17, 2, "tint"),
      L(2.5, 8.5, 8, 8.5),
      L(2.5, 15.5, 8, 15.5),
      L(16, 12, 21.5, 12),
      POLY(
        [
          [19.2, 9.6],
          [21.6, 12],
          [19.2, 14.4],
        ],
        false,
      ),
      L(12, 7.5, 12, 16.5),
    ],
  },
  {
    id: "aws:sqs",
    name: "AWS SQS",
    shortLabel: "SQS",
    badge: "AWS",
    category: "aws",
    defaultColor: "pink",
    keywords: ["sqs", "queue", "aws queue", "message queue", "async"],
    paths: [
      R(3, 5.5, 18, 13, 2.5, "tint"),
      R(6, 8.5, 3, 7, 0.8),
      R(10.5, 8.5, 3, 7, 0.8),
      R(15, 8.5, 3, 7, 0.8),
    ],
  },
  {
    id: "aws:sns",
    name: "AWS SNS",
    shortLabel: "SNS",
    badge: "AWS",
    category: "aws",
    defaultColor: "pink",
    keywords: ["sns", "topic", "fanout", "notifications", "pubsub", "aws events"],
    paths: [
      C(6.5, 12, 3, "tint"),
      C(18, 6.5, 2.3, "tint"),
      C(18, 12, 2.3, "tint"),
      C(18, 17.5, 2.3, "tint"),
      L(9.2, 10.6, 15.9, 7.4),
      L(9.5, 12, 15.7, 12),
      L(9.2, 13.4, 15.9, 16.6),
    ],
  },
  {
    id: "aws:cloudfront",
    name: "AWS CloudFront",
    shortLabel: "CloudFront",
    badge: "AWS",
    category: "aws",
    defaultColor: "pink",
    keywords: ["cloudfront", "cdn", "edge", "cache", "distribution", "aws cdn"],
    paths: [
      C(12, 12, 8.5, "tint"),
      E(12, 12, 4, 8.5),
      L(3.8, 9.2, 20.2, 9.2),
      L(3.8, 14.8, 20.2, 14.8),
    ],
  },
  {
    id: "aws:ecs",
    name: "AWS ECS / Fargate",
    shortLabel: "ECS",
    badge: "AWS",
    category: "aws",
    defaultColor: "amber",
    keywords: ["ecs", "fargate", "containers", "aws docker", "tasks"],
    paths: [
      POLY(
        [
          [12, 2.8],
          [20, 7.2],
          [20, 16.8],
          [12, 21.2],
          [4, 16.8],
          [4, 7.2],
        ],
        true,
        "tint",
      ),
      L(12, 2.8, 12, 12),
      L(12, 12, 20, 7.2),
      L(12, 12, 4, 7.2),
      L(12, 12, 12, 21.2),
    ],
  },
  {
    id: "aws:eks",
    name: "AWS EKS",
    shortLabel: "EKS",
    badge: "AWS",
    category: "aws",
    defaultColor: "amber",
    keywords: ["eks", "aws kubernetes", "k8s", "cluster"],
    paths: [
      POLY(
        [
          [12, 2.5],
          [19.8, 6.4],
          [21, 14.8],
          [15.6, 20.8],
          [8.4, 20.8],
          [3, 14.8],
          [4.2, 6.4],
        ],
        true,
        "tint",
      ),
      C(12, 12, 3.3),
      L(12, 5.2, 12, 8.7),
      L(15, 13.6, 18.2, 15.2),
      L(9, 13.6, 5.8, 15.2),
    ],
  },
  {
    id: "aws:bedrock",
    name: "AWS Bedrock",
    shortLabel: "Bedrock",
    badge: "AWS",
    category: "aws",
    defaultColor: "green",
    keywords: ["bedrock", "aws ai", "foundation model", "llm", "genai"],
    paths: [
      P("M12 3L14.5 9.5L21 12L14.5 14.5L12 21L9.5 14.5L3 12L9.5 9.5Z", "tint"),
      C(12, 12, 2.2),
    ],
  },

  // ---- GCP ----
  {
    id: "gcp:cloud-run",
    name: "GCP Cloud Run",
    shortLabel: "Cloud Run",
    badge: "GCP",
    category: "gcp",
    defaultColor: "blue",
    keywords: ["cloud run", "cloudrun", "gcp serverless", "container", "knative"],
    paths: [
      POLY(
        [
          [4.5, 4.5],
          [14, 4.5],
          [20.5, 12],
          [14, 19.5],
          [4.5, 19.5],
          [9.5, 12],
        ],
        true,
        "tint",
      ),
      L(10, 12, 19.5, 12),
    ],
  },
  {
    id: "gcp:compute",
    name: "GCP Compute Engine",
    shortLabel: "GCE",
    badge: "GCP",
    category: "gcp",
    defaultColor: "blue",
    keywords: ["gce", "compute engine", "gcp vm", "instance", "gcp compute"],
    paths: [
      R(6, 6, 12, 12, 2, "tint"),
      R(9.2, 9.2, 5.6, 5.6, 0.8),
      L(9, 2.8, 9, 6),
      L(12, 2.8, 12, 6),
      L(15, 2.8, 15, 6),
      L(9, 18, 9, 21.2),
      L(12, 18, 12, 21.2),
      L(15, 18, 15, 21.2),
      L(2.8, 9, 6, 9),
      L(2.8, 15, 6, 15),
      L(18, 9, 21.2, 9),
      L(18, 15, 21.2, 15),
    ],
  },
  {
    id: "gcp:cloud-functions",
    name: "GCP Cloud Functions",
    shortLabel: "Functions",
    badge: "GCP",
    category: "gcp",
    defaultColor: "blue",
    keywords: ["cloud functions", "gcp lambda", "serverless", "faas", "gcf"],
    paths: [
      P("M7.5 5.5C5.2 5.5 5.2 9.5 3.5 12C5.2 14.5 5.2 18.5 7.5 18.5"),
      P("M16.5 5.5C18.8 5.5 18.8 9.5 20.5 12C18.8 14.5 18.8 18.5 16.5 18.5"),
      C(9.5, 12, 1.2, "current"),
      C(12, 12, 1.2, "current"),
      C(14.5, 12, 1.2, "current"),
    ],
  },
  {
    id: "gcp:gcs",
    name: "GCP Cloud Storage",
    shortLabel: "GCS",
    badge: "GCP",
    category: "gcp",
    defaultColor: "blue",
    keywords: ["gcs", "cloud storage", "gcp bucket", "object store", "blob"],
    paths: [
      R(3.5, 4.5, 17, 6.5, 1.8, "tint"),
      R(3.5, 13, 17, 6.5, 1.8, "tint"),
      L(7, 7.8, 13, 7.8),
      C(17, 7.8, 1.1, "current"),
      L(7, 16.2, 13, 16.2),
      C(17, 16.2, 1.1, "current"),
    ],
  },
  {
    id: "gcp:bigquery",
    name: "GCP BigQuery",
    shortLabel: "BigQuery",
    badge: "GCP",
    category: "gcp",
    defaultColor: "blue",
    keywords: ["bigquery", "bq", "analytics", "data warehouse", "olap", "gcp warehouse"],
    paths: [
      C(10.8, 10.8, 7.2, "tint"),
      L(16, 16, 20.8, 20.8),
      L(8, 13.8, 8, 10.5),
      L(10.8, 13.8, 10.8, 7.8),
      L(13.6, 13.8, 13.6, 9.6),
    ],
  },
  {
    id: "gcp:spanner",
    name: "GCP Cloud Spanner",
    shortLabel: "Spanner",
    badge: "GCP",
    category: "gcp",
    defaultColor: "blue",
    keywords: ["spanner", "distributed sql", "gcp db", "global database"],
    paths: [
      C(12, 12, 3.2, "tint"),
      C(12, 4.5, 2, "tint"),
      C(18.5, 16, 2, "tint"),
      C(5.5, 16, 2, "tint"),
      L(12, 6.5, 12, 8.8),
      L(14.8, 13.6, 16.8, 14.9),
      L(9.2, 13.6, 7.2, 14.9),
    ],
  },
  {
    id: "gcp:cloud-sql",
    name: "GCP Cloud SQL",
    shortLabel: "Cloud SQL",
    badge: "GCP",
    category: "gcp",
    defaultColor: "blue",
    keywords: ["cloud sql", "gcp postgres", "gcp mysql", "sql"],
    paths: [
      E(12, 6, 7.2, 2.8, "tint"),
      P("M4.8 6V17.5C4.8 19.2 8 20.5 12 20.5C16 20.5 19.2 19.2 19.2 17.5V6", "tint"),
      P("M4.8 11.8C4.8 13.5 8 14.8 12 14.8C16 14.8 19.2 13.5 19.2 11.8"),
    ],
  },
  {
    id: "gcp:pubsub",
    name: "GCP Pub/Sub",
    shortLabel: "Pub/Sub",
    badge: "GCP",
    category: "gcp",
    defaultColor: "blue",
    keywords: ["gcp pubsub", "pubsub", "messaging", "events", "topic"],
    paths: [
      C(12, 12, 3, "tint"),
      C(12, 4.5, 2, "tint"),
      C(19, 8.5, 2, "tint"),
      C(19, 15.5, 2, "tint"),
      C(12, 19.5, 2, "tint"),
      C(5, 15.5, 2, "tint"),
      C(5, 8.5, 2, "tint"),
      L(12, 6.5, 12, 9),
      L(14.6, 10.6, 17.2, 9.4),
      L(14.6, 13.4, 17.2, 14.6),
      L(12, 15, 12, 17.5),
      L(9.4, 13.4, 6.8, 14.6),
      L(9.4, 10.6, 6.8, 9.4),
    ],
  },
  {
    id: "gcp:gke",
    name: "GCP GKE",
    shortLabel: "GKE",
    badge: "GCP",
    category: "gcp",
    defaultColor: "blue",
    keywords: ["gke", "gcp kubernetes", "k8s", "cluster"],
    paths: [
      POLY(
        [
          [12, 2.8],
          [19.8, 7.2],
          [19.8, 16.8],
          [12, 21.2],
          [4.2, 16.8],
          [4.2, 7.2],
        ],
        true,
        "tint",
      ),
      C(12, 12, 2.8),
      L(12, 5.5, 12, 9.2),
      L(14.4, 13.4, 17.5, 15.2),
      L(9.6, 13.4, 6.5, 15.2),
    ],
  },
  {
    id: "gcp:vertex-ai",
    name: "GCP Vertex AI",
    shortLabel: "Vertex AI",
    badge: "GCP",
    category: "gcp",
    defaultColor: "blue",
    keywords: ["vertex", "vertex ai", "gemini", "gcp ai", "ml platform"],
    paths: [
      POLY(
        [
          [12, 3.2],
          [20.2, 17.5],
          [3.8, 17.5],
        ],
        true,
        "tint",
      ),
      C(12, 13, 2.2),
      L(12, 3.2, 12, 10.8),
      L(13.9, 14.2, 20.2, 17.5),
      L(10.1, 14.2, 3.8, 17.5),
    ],
  },

  // ---- KUBERNETES ----
  {
    id: "k8s:cluster",
    name: "Kubernetes Cluster",
    shortLabel: "K8s Cluster",
    badge: "K8S",
    category: "k8s",
    defaultColor: "blue",
    keywords: ["kubernetes", "k8s", "cluster", "helm", "control plane"],
    paths: [
      POLY(
        [
          [12, 2.4],
          [19.5, 6],
          [21.2, 14.2],
          [16, 20.8],
          [8, 20.8],
          [2.8, 14.2],
          [4.5, 6],
        ],
        true,
        "tint",
      ),
      C(12, 12, 4.2),
      C(12, 12, 1.4, "current"),
      L(12, 4.5, 12, 7.8),
      L(15.6, 14.2, 18.6, 16),
      L(8.4, 14.2, 5.4, 16),
    ],
  },
  {
    id: "k8s:pod",
    name: "Kubernetes Pod",
    shortLabel: "Pod",
    badge: "K8S",
    category: "k8s",
    defaultColor: "blue",
    keywords: ["pod", "k8s pod", "container pod", "workload"],
    paths: [
      POLY(
        [
          [12, 3],
          [19.8, 7.4],
          [19.8, 16.6],
          [12, 21],
          [4.2, 16.6],
          [4.2, 7.4],
        ],
        true,
        "tint",
      ),
      R(8.5, 8.8, 7, 6.4, 1.2),
    ],
  },
  {
    id: "k8s:service",
    name: "Kubernetes Service",
    shortLabel: "K8s Service",
    badge: "K8S",
    category: "k8s",
    defaultColor: "blue",
    keywords: ["k8s service", "svc", "clusterip", "nodeport"],
    paths: [
      C(12, 5.5, 2.5, "tint"),
      C(5.8, 17.5, 2.5, "tint"),
      C(12, 17.5, 2.5, "tint"),
      C(18.2, 17.5, 2.5, "tint"),
      L(12, 8, 12, 15),
      L(10.6, 7.8, 6.8, 15.2),
      L(13.4, 7.8, 17.2, 15.2),
    ],
  },
  {
    id: "k8s:deployment",
    name: "Kubernetes Deployment",
    shortLabel: "Deployment",
    badge: "K8S",
    category: "k8s",
    defaultColor: "blue",
    keywords: ["deployment", "replicaset", "rollout", "k8s deploy"],
    paths: [R(3.5, 4, 11, 11, 2, "tint"), R(9.5, 9, 11, 11, 2, "tint")],
  },
  {
    id: "k8s:ingress",
    name: "Kubernetes Ingress",
    shortLabel: "Ingress",
    badge: "K8S",
    category: "k8s",
    defaultColor: "green",
    keywords: ["ingress", "k8s gateway", "router", "nginx ingress"],
    paths: [
      R(10, 4, 10.5, 16, 2.5, "tint"),
      L(3, 12, 14.5, 12),
      POLY(
        [
          [11.5, 8.8],
          [15, 12],
          [11.5, 15.2],
        ],
        false,
      ),
    ],
  },
  {
    id: "k8s:statefulset",
    name: "Kubernetes StatefulSet",
    shortLabel: "StatefulSet",
    badge: "K8S",
    category: "k8s",
    defaultColor: "blue",
    keywords: ["statefulset", "sts", "stateful", "replicas"],
    paths: [
      R(3.5, 5, 5, 14, 1.2, "tint"),
      R(9.5, 5, 5, 14, 1.2, "tint"),
      R(15.5, 5, 5, 14, 1.2, "tint"),
    ],
  },
  {
    id: "k8s:configmap",
    name: "ConfigMap / Secret",
    shortLabel: "Config",
    badge: "K8S",
    category: "k8s",
    defaultColor: "ink",
    keywords: ["configmap", "secret", "env", "configuration", "vault"],
    paths: [
      R(4.5, 3.5, 15, 17, 2, "tint"),
      L(8, 8.5, 16, 8.5),
      L(8, 12, 16, 12),
      L(8, 15.5, 13, 15.5),
    ],
  },
  {
    id: "k8s:pv",
    name: "Persistent Volume",
    shortLabel: "Volume",
    badge: "K8S",
    category: "k8s",
    defaultColor: "green",
    keywords: ["pv", "pvc", "persistent volume", "disk", "ebs", "storage"],
    paths: [
      R(3.5, 6, 17, 12, 2.5, "tint"),
      L(3.5, 14, 20.5, 14),
      C(16.8, 16, 1, "current"),
      L(7, 10, 13, 10),
    ],
  },

  // ---- DATABASES & STORAGE ----
  {
    id: "database:sql",
    name: "SQL Database",
    shortLabel: "Database",
    category: "database",
    defaultColor: "blue",
    keywords: ["database", "db", "sql", "postgres", "postgresql", "mysql", "sqlite", "relational"],
    paths: [
      E(12, 5.8, 7.5, 2.8, "tint"),
      P("M4.5 5.8V18.2C4.5 19.8 7.9 21 12 21C16.1 21 19.5 19.8 19.5 18.2V5.8", "tint"),
      P("M4.5 10.2C4.5 11.8 7.9 13 12 13C16.1 13 19.5 11.8 19.5 10.2"),
      P("M4.5 14.5C4.5 16.1 7.9 17.3 12 17.3C16.1 17.3 19.5 16.1 19.5 14.5"),
    ],
  },
  {
    id: "database:nosql",
    name: "NoSQL / Document DB",
    shortLabel: "NoSQL DB",
    category: "database",
    defaultColor: "green",
    keywords: ["nosql", "mongodb", "mongo", "document", "firestore", "json db"],
    paths: [
      R(4.5, 3.5, 15, 17, 2.2, "tint"),
      P("M9.5 8.5C8.2 8.5 8.2 10.5 7.2 12C8.2 13.5 8.2 15.5 9.5 15.5"),
      P("M14.5 8.5C15.8 8.5 15.8 10.5 16.8 12C15.8 13.5 15.8 15.5 14.5 15.5"),
    ],
  },
  {
    id: "database:cache",
    name: "Cache / Redis",
    shortLabel: "Cache",
    category: "database",
    defaultColor: "red",
    keywords: ["cache", "redis", "memcached", "in-memory", "kv", "key-value", "valkey"],
    paths: [
      POLY(
        [
          [12, 3.5],
          [20.5, 7.8],
          [12, 12],
          [3.5, 7.8],
        ],
        true,
        "tint",
      ),
      P("M3.5 12L12 16.2L20.5 12"),
      P("M3.5 16.2L12 20.4L20.5 16.2"),
    ],
  },
  {
    id: "database:vector",
    name: "Vector Database",
    shortLabel: "Vector DB",
    category: "database",
    defaultColor: "pink",
    keywords: ["vector", "vector db", "pgvector", "pinecone", "qdrant", "weaviate", "milvus"],
    paths: [
      E(12, 5.5, 7.2, 2.5, "tint"),
      P("M4.8 5.5V18C4.8 19.5 8 20.8 12 20.8C16 20.8 19.2 19.5 19.2 18V5.5", "tint"),
      C(9.2, 12, 1.3, "current"),
      C(14.8, 11.2, 1.3, "current"),
      C(12.2, 16, 1.3, "current"),
      L(9.2, 12, 14.8, 11.2),
      L(9.2, 12, 12.2, 16),
      L(14.8, 11.2, 12.2, 16),
    ],
  },
  {
    id: "database:graph",
    name: "Graph Database",
    shortLabel: "Graph DB",
    category: "database",
    defaultColor: "pink",
    keywords: ["graph", "neo4j", "knowledge graph", "nodes", "edges"],
    paths: [
      C(12, 5.2, 2.3, "tint"),
      C(5.5, 16.8, 2.3, "tint"),
      C(18.5, 16.8, 2.3, "tint"),
      C(12, 12.5, 2, "tint"),
      L(12, 7.5, 12, 10.5),
      L(10.3, 13.7, 7.4, 15.6),
      L(13.7, 13.7, 16.6, 15.6),
      L(7.8, 16.8, 16.2, 16.8),
    ],
  },
  {
    id: "database:timeseries",
    name: "Time-Series DB",
    shortLabel: "Time-Series",
    category: "database",
    defaultColor: "blue",
    keywords: ["timeseries", "prometheus", "influxdb", "clickhouse", "metrics db"],
    paths: [
      R(3.5, 4, 17, 16, 2.2, "tint"),
      POLY(
        [
          [6, 15],
          [9.5, 11],
          [12.8, 13.5],
          [17.5, 7.8],
        ],
        false,
      ),
      L(6, 17, 18, 17),
    ],
  },
  {
    id: "database:search",
    name: "Search Index",
    shortLabel: "Search",
    category: "database",
    defaultColor: "amber",
    keywords: ["search", "elasticsearch", "opensearch", "algolia", "meilisearch", "full-text"],
    paths: [
      C(10.8, 10.8, 6.8, "tint"),
      L(15.8, 15.8, 20.5, 20.5),
      L(7.8, 10.8, 13.8, 10.8),
      L(10.8, 7.8, 10.8, 13.8),
    ],
  },
  {
    id: "database:object",
    name: "Object / Blob Store",
    shortLabel: "Object Store",
    category: "database",
    defaultColor: "green",
    keywords: ["object", "blob", "minio", "r2", "bucket", "file storage"],
    paths: [
      POLY(
        [
          [12, 3],
          [20, 7.2],
          [20, 16.8],
          [12, 21],
          [4, 16.8],
          [4, 7.2],
        ],
        true,
        "tint",
      ),
      L(4, 7.2, 12, 11.4),
      L(20, 7.2, 12, 11.4),
      L(12, 11.4, 12, 21),
    ],
  },

  // ---- QUEUES & EVENTS ----
  {
    id: "queue:queue",
    name: "Message Queue",
    shortLabel: "Queue",
    category: "queue",
    defaultColor: "amber",
    keywords: ["queue", "rabbitmq", "bullmq", "celery", "job queue", "broker"],
    paths: [
      R(3, 6.5, 18, 11, 2.2, "tint"),
      L(7.5, 6.5, 7.5, 17.5),
      L(12, 6.5, 12, 17.5),
      L(16.5, 6.5, 16.5, 17.5),
    ],
  },
  {
    id: "queue:kafka",
    name: "Event Stream / Kafka",
    shortLabel: "Kafka",
    category: "queue",
    defaultColor: "pink",
    keywords: ["kafka", "redpanda", "kinesis", "stream", "event log", "streaming"],
    paths: [
      C(7.5, 12, 2.8, "tint"),
      C(16.5, 5.8, 2.2, "tint"),
      C(16.5, 12, 2.2, "tint"),
      C(16.5, 18.2, 2.2, "tint"),
      L(7.5, 4, 7.5, 9.2),
      L(7.5, 14.8, 7.5, 20),
      L(10, 10.6, 14.6, 7.2),
      L(10.3, 12, 14.3, 12),
      L(10, 13.4, 14.6, 16.8),
    ],
  },
  {
    id: "queue:pubsub",
    name: "Event Bus / PubSub",
    shortLabel: "Event Bus",
    category: "queue",
    defaultColor: "pink",
    keywords: ["event bus", "eventbridge", "nats", "pubsub", "broker"],
    paths: [
      L(3, 12, 21, 12),
      C(7, 12, 2, "tint"),
      C(12, 12, 2, "tint"),
      C(17, 12, 2, "tint"),
      L(7, 5, 7, 10),
      L(12, 14, 12, 19),
      L(17, 5, 17, 10),
    ],
  },
  {
    id: "queue:dlq",
    name: "Dead-Letter Queue",
    shortLabel: "DLQ",
    category: "queue",
    defaultColor: "red",
    keywords: ["dlq", "dead letter", "retry queue", "failed messages"],
    paths: [R(3, 5.5, 18, 13, 2.2, "tint"), L(9, 9, 15, 15), L(15, 9, 9, 15)],
  },
  {
    id: "queue:webhook",
    name: "Webhook",
    shortLabel: "Webhook",
    category: "queue",
    defaultColor: "amber",
    keywords: ["webhook", "callback", "http hook", "trigger"],
    paths: [
      C(12, 6.2, 2.5, "tint"),
      C(6.8, 16.8, 2.5, "tint"),
      C(17.2, 16.8, 2.5, "tint"),
      P("M10.5 8.4L6.8 14.3"),
      P("M13.5 8.4L17.2 14.3"),
      P("M9.3 16.8H14.7"),
    ],
  },
  {
    id: "queue:cron",
    name: "Scheduler / Cron",
    shortLabel: "Cron",
    category: "queue",
    defaultColor: "ink",
    keywords: ["cron", "scheduler", "timer", "periodic", "schedule"],
    paths: [C(12, 12, 8.2, "tint"), L(12, 7.2, 12, 12), L(12, 12, 15.8, 14.2)],
  },

  // ---- NETWORK & EDGE ----
  {
    id: "network:load-balancer",
    name: "Load Balancer",
    shortLabel: "Load Balancer",
    category: "network",
    defaultColor: "green",
    keywords: ["load balancer", "alb", "nlb", "elb", "haproxy", "nginx", "lb"],
    paths: [
      C(5.2, 12, 2.5, "tint"),
      R(15.5, 4, 5, 4, 1, "tint"),
      R(15.5, 10, 5, 4, 1, "tint"),
      R(15.5, 16, 5, 4, 1, "tint"),
      L(7.7, 10.6, 15.5, 6),
      L(7.7, 12, 15.5, 12),
      L(7.7, 13.4, 15.5, 18),
    ],
  },
  {
    id: "network:api-gateway",
    name: "API Gateway",
    shortLabel: "API Gateway",
    category: "network",
    defaultColor: "green",
    keywords: ["gateway", "api", "kong", "envoy", "graphql", "proxy", "reverse proxy"],
    paths: [
      R(7.5, 3.5, 9, 17, 2.2, "tint"),
      L(2.5, 9, 7.5, 9),
      L(2.5, 15, 7.5, 15),
      L(16.5, 9, 21.5, 9),
      L(16.5, 15, 21.5, 15),
      C(12, 12, 2),
    ],
  },
  {
    id: "network:cdn",
    name: "CDN / Edge",
    shortLabel: "CDN",
    category: "network",
    defaultColor: "green",
    keywords: ["cdn", "cloudflare", "fastly", "edge", "global"],
    paths: [
      C(12, 12, 8.2, "tint"),
      E(12, 12, 3.8, 8.2),
      L(3.8, 12, 20.2, 12),
      P("M5.5 7.5C8.5 9 15.5 9 18.5 7.5"),
      P("M5.5 16.5C8.5 15 15.5 15 18.5 16.5"),
    ],
  },
  {
    id: "network:firewall",
    name: "Firewall / WAF",
    shortLabel: "Firewall",
    category: "network",
    defaultColor: "red",
    keywords: ["firewall", "waf", "security", "shield", "cloud armor", "ddos"],
    paths: [
      P("M12 3L19.5 6.2V11.8C19.5 16.4 16.2 19.6 12 21.2C7.8 19.6 4.5 16.4 4.5 11.8V6.2Z", "tint"),
      L(8.5, 12, 11, 14.5),
      L(11, 14.5, 15.8, 9.6),
    ],
  },
  {
    id: "network:dns",
    name: "DNS / Routing",
    shortLabel: "DNS",
    category: "network",
    defaultColor: "green",
    keywords: ["dns", "route53", "domain", "resolver", "nameserver"],
    paths: [
      R(3.5, 4, 17, 5.5, 1.5, "tint"),
      R(3.5, 14.5, 7, 5.5, 1.5, "tint"),
      R(13.5, 14.5, 7, 5.5, 1.5, "tint"),
      L(12, 9.5, 12, 12),
      L(7, 12, 17, 12),
      L(7, 12, 7, 14.5),
      L(17, 12, 17, 14.5),
    ],
  },
  {
    id: "network:vpc",
    name: "VPC / Private Network",
    shortLabel: "VPC",
    category: "network",
    defaultColor: "green",
    keywords: ["vpc", "subnet", "private network", "vnet", "vlan", "cidr"],
    paths: [
      P(
        "M7.5 18.5H17C19.5 18.5 21 16.8 21 14.6C21 12.6 19.6 11 17.6 10.7C17 7.5 14.3 5.5 11.2 5.5C8 5.5 5.4 7.8 5 11C3.6 11.6 3 13 3 14.6C3 16.8 4.8 18.5 7.5 18.5Z",
        "tint",
      ),
      R(9.5, 11.5, 5, 4, 0.8),
      P("M10.5 11.5V10.2C10.5 9.3 11.2 8.7 12 8.7C12.8 8.7 13.5 9.3 13.5 10.2V11.5"),
    ],
  },
  {
    id: "network:internet",
    name: "Internet / Cloud",
    shortLabel: "Cloud",
    category: "network",
    defaultColor: "ink",
    keywords: ["internet", "cloud", "external", "public", "saas", "third party"],
    paths: [
      P(
        "M7.2 18.2H17.2C19.5 18.2 21 16.5 21 14.4C21 12.5 19.6 11 17.6 10.7C17 7.6 14.4 5.6 11.3 5.6C8.1 5.6 5.6 7.8 5.1 10.9C3.7 11.5 3 12.9 3 14.5C3 16.6 4.7 18.2 7.2 18.2Z",
        "tint",
      ),
    ],
  },

  // ---- AI & ML ----
  {
    id: "ai:llm",
    name: "LLM / Foundation Model",
    shortLabel: "LLM",
    category: "ai",
    defaultColor: "pink",
    keywords: ["llm", "model", "gpt", "claude", "gemini", "openai", "anthropic", "inference"],
    paths: [
      P("M12 2.8L14.4 9.2L21 11.8L14.4 14.4L12 21L9.6 14.4L3 11.8L9.6 9.2Z", "tint"),
      C(18.2, 5.6, 1.3, "current"),
    ],
  },
  {
    id: "ai:agent",
    name: "AI Agent",
    shortLabel: "AI Agent",
    category: "ai",
    defaultColor: "pink",
    keywords: ["agent", "ai agent", "bot", "copilot", "assistant", "autonomous"],
    paths: [
      R(4.5, 7, 15, 12.5, 3, "tint"),
      L(12, 3.2, 12, 7),
      C(12, 3, 1.2, "current"),
      C(9.2, 12.5, 1.3, "current"),
      C(14.8, 12.5, 1.3, "current"),
      L(9.5, 16, 14.5, 16),
    ],
  },
  {
    id: "ai:embedding",
    name: "Embedding Model",
    shortLabel: "Embeddings",
    category: "ai",
    defaultColor: "pink",
    keywords: ["embedding", "embeddings", "encoder", "vectors", "semantic"],
    paths: [
      C(5, 7, 1.8, "tint"),
      C(5, 12, 1.8, "tint"),
      C(5, 17, 1.8, "tint"),
      C(12, 9, 1.8, "tint"),
      C(12, 15, 1.8, "tint"),
      C(19, 12, 1.8, "tint"),
      L(6.8, 7.6, 10.3, 8.6),
      L(6.8, 12, 10.3, 9.4),
      L(6.8, 12, 10.3, 14.6),
      L(6.8, 16.4, 10.3, 15.4),
      L(13.8, 9.6, 17.3, 11.4),
      L(13.8, 14.4, 17.3, 12.6),
    ],
  },
  {
    id: "ai:rag",
    name: "RAG / Retrieval",
    shortLabel: "RAG",
    category: "ai",
    defaultColor: "pink",
    keywords: ["rag", "retrieval", "knowledge", "context", "grounding"],
    paths: [
      R(3.5, 4, 10, 14, 1.8, "tint"),
      L(6.2, 8.2, 10.8, 8.2),
      L(6.2, 11.5, 10.8, 11.5),
      C(16.2, 15.2, 3.6, "tint"),
      L(18.8, 17.8, 21.2, 20.2),
    ],
  },
  {
    id: "ai:gpu",
    name: "GPU / Accelerator",
    shortLabel: "GPU",
    category: "ai",
    defaultColor: "amber",
    keywords: ["gpu", "tpu", "nvidia", "h100", "b200", "cuda", "training", "accelerator"],
    paths: [
      R(3, 6.5, 18, 11, 2, "tint"),
      C(8.8, 12, 3.1),
      C(15.6, 12, 3.1),
      L(6.5, 17.5, 6.5, 20),
      L(10.5, 17.5, 10.5, 20),
      L(14.5, 17.5, 14.5, 20),
    ],
  },
  {
    id: "ai:mcp",
    name: "MCP / Tool Server",
    shortLabel: "MCP Tools",
    category: "ai",
    defaultColor: "blue",
    keywords: ["mcp", "tool", "tools", "plugin", "function calling", "integration"],
    paths: [
      R(4, 4, 7, 7, 1.6, "tint"),
      R(13, 13, 7, 7, 1.6, "tint"),
      L(11, 7.5, 16.5, 7.5),
      L(16.5, 7.5, 16.5, 13),
      L(7.5, 11, 7.5, 16.5),
      L(7.5, 16.5, 13, 16.5),
    ],
  },
  {
    id: "ai:eval",
    name: "Eval / Judge",
    shortLabel: "Eval",
    category: "ai",
    defaultColor: "green",
    keywords: ["eval", "benchmark", "judge", "score", "guardrail", "qa"],
    paths: [R(4, 3.5, 16, 17, 2.2, "tint"), L(8, 12.2, 10.8, 15), L(10.8, 15, 16.4, 9.2)],
  },

  // ---- INFRA & APPS ----
  {
    id: "infra:user",
    name: "User / Actor",
    shortLabel: "User",
    category: "infra",
    defaultColor: "ink",
    keywords: ["user", "client", "person", "actor", "customer", "developer"],
    paths: [
      C(12, 7.5, 3.6, "tint"),
      P("M4.8 20C5.3 15.8 8.2 13.6 12 13.6C15.8 13.6 18.7 15.8 19.2 20Z", "tint"),
    ],
  },
  {
    id: "infra:browser",
    name: "Web App / Browser",
    shortLabel: "Web App",
    category: "infra",
    defaultColor: "ink",
    keywords: ["browser", "web", "frontend", "react", "next", "spa", "ui"],
    paths: [
      R(3, 4.5, 18, 15, 2.2, "tint"),
      L(3, 9, 21, 9),
      C(6, 6.8, 0.8, "current"),
      C(8.6, 6.8, 0.8, "current"),
    ],
  },
  {
    id: "infra:mobile",
    name: "Mobile App",
    shortLabel: "Mobile",
    category: "infra",
    defaultColor: "ink",
    keywords: ["mobile", "ios", "android", "phone", "app"],
    paths: [R(6.5, 2.8, 11, 18.4, 2.2, "tint"), L(10.2, 18.2, 13.8, 18.2)],
  },
  {
    id: "infra:server",
    name: "Server / Backend",
    shortLabel: "Server",
    category: "infra",
    defaultColor: "ink",
    keywords: ["server", "backend", "api", "host", "node", "daemon", "compute"],
    paths: [
      R(3.5, 4, 17, 6.5, 1.8, "tint"),
      R(3.5, 13.5, 17, 6.5, 1.8, "tint"),
      C(7, 7.2, 1, "current"),
      L(10.5, 7.2, 17, 7.2),
      C(7, 16.8, 1, "current"),
      L(10.5, 16.8, 17, 16.8),
    ],
  },
  {
    id: "infra:microservice",
    name: "Microservice",
    shortLabel: "Service",
    category: "infra",
    defaultColor: "blue",
    keywords: ["microservice", "service", "worker", "module", "daemon"],
    paths: [
      POLY(
        [
          [12, 3],
          [19.8, 7.4],
          [19.8, 16.6],
          [12, 21],
          [4.2, 16.6],
          [4.2, 7.4],
        ],
        true,
        "tint",
      ),
      C(12, 12, 3),
    ],
  },
  {
    id: "infra:container",
    name: "Container / Docker",
    shortLabel: "Container",
    category: "infra",
    defaultColor: "blue",
    keywords: ["container", "docker", "oci", "image", "sandbox"],
    paths: [
      R(3, 11, 18, 8.5, 2, "tint"),
      R(5.5, 5.5, 4, 4, 0.8, "tint"),
      R(10.5, 5.5, 4, 4, 0.8, "tint"),
      R(15.5, 5.5, 3, 4, 0.8, "tint"),
      L(6.5, 15.2, 17.5, 15.2),
    ],
  },
  {
    id: "infra:auth",
    name: "Auth / Identity",
    shortLabel: "Auth",
    category: "infra",
    defaultColor: "amber",
    keywords: ["auth", "iam", "oauth", "jwt", "sso", "identity", "login", "cognito"],
    paths: [
      R(4.5, 10.5, 15, 10, 2.2, "tint"),
      P("M8 10.5V7.8C8 5.5 9.8 3.8 12 3.8C14.2 3.8 16 5.5 16 7.8V10.5"),
      C(12, 15, 1.3, "current"),
    ],
  },
  {
    id: "infra:monitoring",
    name: "Observability / Logs",
    shortLabel: "Monitoring",
    category: "infra",
    defaultColor: "green",
    keywords: ["monitoring", "observability", "logs", "metrics", "datadog", "grafana", "otel"],
    paths: [
      R(3, 4.5, 18, 15, 2.2, "tint"),
      POLY(
        [
          [5.5, 13],
          [8.8, 13],
          [10.5, 8.5],
          [13.4, 15.8],
          [15.2, 12],
          [18.5, 12],
        ],
        false,
      ),
    ],
  },
];

export const SPACES_ICON_BY_ID: ReadonlyMap<string, SpaceIconDefinition> = new Map(
  SPACES_ICONS.map((icon) => [icon.id, icon]),
);

function normalizeToken(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-");
}

function scoreIconMatch(icon: SpaceIconDefinition, queryNorm: string, terms: string[]): number {
  const idNorm = icon.id.toLowerCase();
  const slug = idNorm.split(":")[1] ?? idNorm;
  const nameNorm = normalizeToken(icon.name);
  const shortNorm = normalizeToken(icon.shortLabel);
  if (
    idNorm === queryNorm ||
    slug === queryNorm ||
    shortNorm === queryNorm ||
    nameNorm === queryNorm
  ) {
    return 100;
  }
  const haystack = [icon.id, icon.name, icon.shortLabel, icon.category, ...icon.keywords]
    .join(" ")
    .toLowerCase();
  if (icon.keywords.some((kw) => normalizeToken(kw) === queryNorm)) {
    return 85;
  }
  if (terms.every((t) => haystack.includes(t))) {
    let score = 50;
    if (nameNorm.includes(queryNorm) || slug.includes(queryNorm)) score += 20;
    if (icon.keywords.some((kw) => kw.toLowerCase().includes(queryNorm))) score += 10;
    return score;
  }
  return 0;
}

export function searchSpaceIcons(
  query?: string,
  category?: SpaceIconCategoryId,
): SpaceIconDefinition[] {
  const pool = category ? SPACES_ICONS.filter((i) => i.category === category) : SPACES_ICONS;
  const raw = (query ?? "").trim().toLowerCase();
  if (!raw) return [...pool];
  const queryNorm = normalizeToken(raw);
  const terms = raw.split(/\s+/).filter(Boolean);
  const scored: Array<{ icon: SpaceIconDefinition; score: number }> = [];
  for (const icon of pool) {
    const score = scoreIconMatch(icon, queryNorm, terms);
    if (score > 0) scored.push({ icon, score });
  }
  scored.sort((a, b) => b.score - a.score || a.icon.id.localeCompare(b.icon.id));
  return scored.map((entry) => entry.icon);
}

/**
 * Resolves an exact canonical icon id (e.g. "aws:lambda") or common alias (e.g. "lambda",
 * "postgres", "kafka", "cloud-run", "bigquery", "k8s-pod") to its SpaceIconDefinition.
 */
export function resolveSpaceIcon(input: string): SpaceIconDefinition | null {
  const trimmed = input.trim().toLowerCase();
  if (!trimmed) return null;
  const direct = SPACES_ICON_BY_ID.get(trimmed);
  if (direct) return direct;

  // Support slash or dash separators (e.g. "aws/lambda", "aws-lambda", "gcp-cloud-run").
  for (const sep of ["/", "-", " "]) {
    const idx = trimmed.indexOf(sep);
    if (idx > 0) {
      const candidate = `${trimmed.slice(0, idx)}:${normalizeToken(trimmed.slice(idx + 1))}`;
      const matched = SPACES_ICON_BY_ID.get(candidate);
      if (matched) return matched;
    }
  }

  const preferGeneric = (list: SpaceIconDefinition[]): SpaceIconDefinition =>
    list.find((icon) => !icon.badge) ?? list[0]!;

  const norm = normalizeToken(trimmed);
  // Exact slug / shortLabel match across icons
  const slugMatches = SPACES_ICONS.filter(
    (icon) =>
      (icon.id.split(":")[1] ?? "") === norm ||
      normalizeToken(icon.shortLabel) === norm ||
      normalizeToken(icon.name) === norm,
  );
  if (slugMatches.length > 0) return preferGeneric(slugMatches);

  // Exact keyword match (prefers generic/non-vendor icon if multiple providers share the keyword)
  const kwMatches = SPACES_ICONS.filter((icon) =>
    icon.keywords.some((kw) => normalizeToken(kw) === norm),
  );
  if (kwMatches.length > 0) return preferGeneric(kwMatches);
  return null;
}

export function suggestSpaceIcons(input: string, limit = 6): SpaceIconDefinition[] {
  const matches = searchSpaceIcons(input);
  if (matches.length > 0) return matches.slice(0, limit);
  const tokens = input
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);
  if (tokens.length === 0) return SPACES_ICONS.slice(0, limit);
  const scored: Array<{ icon: SpaceIconDefinition; hits: number }> = [];
  for (const icon of SPACES_ICONS) {
    const hay = [icon.id, icon.name, icon.shortLabel, icon.category, ...icon.keywords]
      .join(" ")
      .toLowerCase();
    const hits = tokens.filter((t) => hay.includes(t)).length;
    if (hits > 0) scored.push({ icon, hits });
  }
  scored.sort((a, b) => b.hits - a.hits || a.icon.id.localeCompare(b.icon.id));
  return scored.slice(0, limit).map((e) => e.icon);
}

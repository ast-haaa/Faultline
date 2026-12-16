<div align="center">

# Faultline

### Observability, Debugging & Replay for AI Agents

Trace executions. Diagnose failures. Understand agent behavior.

A developer-focused platform for inspecting, debugging, and reproducing
AI agent executions across complex multi-agent workflows.

[Overview](#overview) · [Features](#features) · [Architecture](#system-architecture) · [Getting Started](#getting-started)

</div>

---

## Overview

Faultline is an AI agent observability and debugging platform designed
to provide visibility into the execution of intelligent agents,
LLM-powered applications, and multi-agent workflows.

Traditional debugging tools are not designed for systems where model
responses, tool calls, execution paths, and intermediate states can
change between runs.

Faultline addresses this challenge by capturing structured execution
traces, analyzing runtime behavior, identifying failures, and enabling
replay of recorded executions.

It brings agent execution, performance monitoring, workflow visualization,
and debugging into a unified developer interface.

## The Problem

As AI applications become more autonomous, understanding their behavior
becomes increasingly difficult.

Developers frequently encounter:

- Non-deterministic model responses.
- Unexpected agent decisions and execution paths.
- Repeated or unsuccessful tool invocations.
- Failures across interconnected agents.
- Growing context windows and token consumption.
- Difficulty reproducing previous execution failures.
- Limited visibility into latency and operational costs.
- Behavioral regressions after prompt or model changes.

Faultline makes these execution patterns observable, inspectable,
and easier to reproduce.

---

## Features

### Agent Observability

- Capture agent executions and intermediate states.
- Inspect LLM requests, responses, and tool invocations.
- Track execution duration, status, and dependencies.
- Monitor token consumption and model usage.
- Explore execution metadata through structured traces.

### Execution Tracing

- Hierarchical trace and span visualization.
- Interactive execution timelines.
- Detailed input and output inspection.
- Parent-child execution relationships.
- Error propagation across execution steps.
- Search and filter recorded executions.

### Automated Failure Analysis

- Identify the first failing execution step.
- Detect repeated tool calls and execution loops.
- Analyze unexpected execution behavior.
- Identify latency and cost bottlenecks.
- Investigate context growth across model calls.

### Replay & Time-Travel Debugging

- Reproduce supported recorded executions.
- Inspect historical execution states.
- Reuse previously captured model and tool responses.
- Explore alternative execution paths through checkpoint forking.
- Reduce unnecessary external API calls during deterministic replay.
- Compare original and replayed executions.

### Multi-Agent Visualization

- Visualize relationships between cooperating agents.
- Inspect agent-to-agent interactions.
- Track execution dependencies.
- Analyze individual agent performance.
- Understand sequential and parallel execution paths.

### Cost & Performance Monitoring

- Track model-level token consumption.
- Monitor execution latency.
- Analyze estimated LLM costs.
- Identify expensive execution steps.
- Compare resource consumption across runs.

### Developer Integration

- Python SDK integration.
- TypeScript SDK integration.
- OpenTelemetry-compatible trace ingestion.
- OpenAI and Anthropic client instrumentation.
- REST API for execution data and analysis.
- Integration with existing agent workflows.

---

## System Architecture

Faultline separates execution instrumentation, trace processing,
storage, analysis, and visualization into independent layers.

```mermaid
flowchart TB

    subgraph APP["Application Layer"]
        A1["LLM Applications"]
        A2["AI Agents"]
        A3["Multi-Agent Workflows"]
    end

    subgraph SDK["Instrumentation Layer"]
        B1["Python SDK"]
        B2["TypeScript SDK"]
        B3["OpenTelemetry"]
        B4["LLM Instrumentation"]
    end

    subgraph API["Backend Layer"]
        C1["FastAPI"]
        C2["Trace Ingestion"]
        C3["Event Processing"]
        C4["Trace Normalization"]
    end

    subgraph STORAGE["Storage Layer"]
        D1[("Execution Traces")]
        D2[("Spans and Events")]
        D3[("Execution Metadata")]
        D4[("Checkpoints")]
    end

    subgraph ENGINE["Analysis and Debugging"]
        E1["Failure Analysis"]
        E2["Replay Engine"]
        E3["Execution Comparison"]
        E4["Cost and Latency Analysis"]
    end

    subgraph UI["Faultline Dashboard"]
        F1["Overview"]
        F2["Trace Explorer"]
        F3["Workflow Visualization"]
        F4["Replay Studio"]
        F5["Performance Analytics"]
    end

    A1 --> SDK
    A2 --> SDK
    A3 --> SDK

    SDK --> C1
    C1 --> C2
    C2 --> C3
    C3 --> C4

    C4 --> STORAGE

    STORAGE --> E1
    STORAGE --> E2
    STORAGE --> E3
    STORAGE --> E4

    ENGINE --> UI
```

### Architecture Components

| Component | Responsibility |
|---|---|
| Instrumentation Layer | Captures execution events from AI applications and agents. |
| Trace Ingestion | Receives execution data through SDKs and OpenTelemetry. |
| Event Processor | Normalizes incoming execution events into structured records. |
| Storage Layer | Persists traces, spans, metadata, and checkpoints. |
| Analysis Engine | Identifies failures, execution patterns, and bottlenecks. |
| Replay Engine | Reconstructs supported recorded executions. |
| Comparison Engine | Analyzes differences between execution runs. |
| Dashboard | Provides interactive debugging and monitoring interfaces. |

---

## Execution Lifecycle

Every agent execution generates a collection of events representing
model calls, tool invocations, intermediate steps, and execution results.

```mermaid
flowchart LR

    A["Agent Initialized"] --> B["Execution Started"]
    B --> C["Events Captured"]
    C --> D["Traces Generated"]
    D --> E["Traces Stored"]
    E --> F["Execution Analyzed"]
    F --> G["Dashboard"]

    G --> H["Inspect"]
    G --> I["Compare"]
    G --> J["Replay"]
```

### Execution Flow

1. An AI agent starts executing a task.
2. The instrumentation layer captures execution events.
3. Model calls and tool invocations are recorded as spans.
4. Events are processed and organized into a structured trace.
5. Trace data is persisted in the storage layer.
6. The analysis engine evaluates execution behavior.
7. Developers inspect results through the Faultline dashboard.

---

## Trace Structure

A trace represents a complete execution, while spans represent
individual operations within that execution.

An execution may contain multiple nested model calls, tool invocations,
agent interactions, and intermediate tasks.

```mermaid
flowchart TD

    A["Root Trace: Agent Execution"]

    A --> B["Span: Input Processing"]
    A --> C["Span: Planning"]
    A --> D["Span: Task Execution"]
    A --> E["Span: Final Response"]

    C --> C1["LLM Request"]
    C --> C2["LLM Response"]

    D --> D1["Tool Invocation"]
    D --> D2["Data Retrieval"]
    D --> D3["Sub-Agent Execution"]

    D3 --> D4["Model Call"]
    D3 --> D5["Tool Result"]
```

Each span can contain execution information such as:

| Attribute | Description |
|---|---|
| Trace ID | Identifier for the complete execution. |
| Span ID | Identifier for an individual operation. |
| Parent Span | Reference to the parent operation. |
| Operation | Model call, tool invocation, or agent task. |
| Input | Data provided to the operation. |
| Output | Result returned by the operation. |
| Duration | Time taken to complete the operation. |
| Status | Execution success or failure. |
| Tokens | Token consumption where applicable. |
| Cost | Estimated model invocation cost. |
| Metadata | Additional execution context. |

---

## Agent Execution Sequence

The following diagram illustrates how execution events are captured
during a typical instrumented AI agent workflow.

```mermaid
sequenceDiagram

    participant U as User
    participant A as AI Agent
    participant L as LLM
    participant T as External Tool
    participant S as Instrumentation
    participant F as Faultline API
    participant D as Database

    U->>A: Submit task
    A->>S: Start trace

    A->>L: Model request
    L-->>A: Model response

    A->>S: Record model span

    A->>T: Invoke tool
    T-->>A: Tool result

    A->>S: Record tool span

    A->>L: Generate final response
    L-->>A: Response

    A->>S: Complete trace
    S->>F: Submit execution data
    F->>F: Process and normalize
    F->>D: Store trace and spans

    A-->>U: Final result

    Note over F,D: Execution available for inspection
```

---

## Replay & Time-Travel Debugging

AI agent behavior can vary even when the same input is provided.
This makes reproducing execution failures difficult.

Faultline's replay capabilities allow developers to inspect previously
recorded execution data and reconstruct supported workflows without
necessarily repeating every external model or tool invocation.

```mermaid
flowchart TD

    A["Original Agent Execution"]

    A --> B["Capture Model Responses"]
    A --> C["Capture Tool Results"]
    A --> D["Capture Execution State"]

    B --> E[("Recorded Execution")]
    C --> E
    D --> E

    E --> F["Replay Engine"]

    F --> G["Deterministic Replay"]
    F --> H["Checkpoint Forking"]
    F --> I["Execution Inspection"]

    G --> J["Reproduced Execution"]
    H --> K["Alternative Execution"]
    I --> L["Debugging Insights"]

    J --> M["Execution Comparison"]
    K --> M
    L --> M
```

### Original Execution vs Replay

```mermaid
sequenceDiagram

    participant A as Agent
    participant L as External LLM
    participant T as External Tool
    participant R as Recorded Data

    rect rgb(120, 120, 120, 0.08)
        Note over A,R: Original Execution

        A->>L: Model request
        L-->>A: Model response
        A->>R: Record response

        A->>T: Tool invocation
        T-->>A: Tool result
        A->>R: Record result
    end

    rect rgb(120, 120, 120, 0.08)
        Note over A,R: Deterministic Replay

        A->>R: Retrieve recorded model response
        R-->>A: Stored response

        A->>R: Retrieve recorded tool result
        R-->>A: Stored result

        Note over A,R: No repeated external calls for recorded operations
    end
```

### Execution Modes

| Mode | Description |
|---|---|
| Record | Execute a workflow and capture its runtime behavior. |
| Replay | Reconstruct supported operations using recorded execution data. |
| Fork | Explore an alternative execution path from a supported checkpoint. |
| Live | Execute against external providers when live execution is explicitly selected. |

Deterministic replay depends on the availability of recorded responses
and the workflow's replay support.

---

## Failure Analysis

Faultline helps developers investigate failures by connecting error
events with their surrounding execution context.

```mermaid
flowchart TD

    A["Agent Execution"] --> B["Planning"]
    B --> C["Model Call"]
    C --> D["Tool Invocation"]

    D --> E{"Tool Successful?"}

    E -->|Yes| F["Continue Execution"]
    E -->|No| G["Failure Detected"]

    G --> H["Inspect Error"]
    G --> I["Analyze Parent Spans"]
    G --> J["Inspect Previous Attempts"]

    H --> K["Failure Diagnosis"]
    I --> K
    J --> K

    K --> L["Debug and Replay"]

    classDef failure fill:#991b1b,color:#ffffff,stroke:#ef4444;
    class G,H failure;
```

Failure analysis can help identify:

- Failed model requests.
- Tool execution errors.
- Repeated invocation patterns.
- Invalid intermediate responses.
- Unexpected retries.
- Execution bottlenecks.
- Downstream failures caused by earlier operations.

---

## Multi-Agent Workflows

Faultline provides visibility into systems where multiple agents
collaborate to complete a larger task.

Instead of inspecting each agent independently, developers can explore
execution relationships and dependencies across the workflow.

```mermaid
flowchart TD

    U["User Request"] --> O["Orchestrator Agent"]

    O --> P["Planning Agent"]

    P --> R1["Research Agent A"]
    P --> R2["Research Agent B"]
    P --> R3["Research Agent C"]

    R1 --> T1["Search Tool"]
    R2 --> T2["Retrieval Tool"]
    R3 --> T3["External API"]

    T1 --> W["Writer Agent"]
    T2 --> W
    T3 --> W

    W --> V["Reviewer Agent"]
    V --> F["Final Response"]

    O -.-> D["Faultline Trace Engine"]
    P -.-> D
    R1 -.-> D
    R2 -.-> D
    R3 -.-> D
    W -.-> D
    V -.-> D

    D --> S[("Execution Storage")]
    S --> UI["Faultline Dashboard"]
```

This enables developers to inspect agent responsibilities, execution
dependencies, individual failures, and resource consumption across
complex workflows.

---

## Dashboard

The Faultline dashboard brings execution monitoring and debugging
tools together in a unified interface.

| Module | Capabilities |
|---|---|
| Overview | Execution metrics, error rates, latency, token usage, and costs. |
| Traces | Search, filter, and inspect recorded agent executions. |
| Trace Details | Hierarchical spans, execution timelines, inputs, outputs, and errors. |
| Workflows | Visual representation of execution paths and dependencies. |
| Swarms | Multi-agent relationships, activity, and execution behavior. |
| Models | Model usage, token consumption, latency, and performance. |
| Tools | Tool invocations, execution arguments, results, and failures. |
| Costs | Model-level and execution-level cost breakdowns. |
| Replay | Inspect and reproduce supported recorded executions. |
| Datasets | Organize recorded executions into reusable evaluation cases. |
| Evaluations | Inspect evaluation results and execution quality. |
| Settings | Manage supported application and runtime configurations. |

### Dashboard Data Flow

```mermaid
flowchart LR

    A[("Execution Database")] --> B["Backend API"]

    B --> C["Metrics"]
    B --> D["Trace Data"]
    B --> E["Workflow Data"]
    B --> F["Replay Data"]

    C --> G["Overview"]
    D --> H["Trace Explorer"]
    E --> I["Workflow Graph"]
    F --> J["Replay Studio"]
```

---

## Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | React, TypeScript, Tailwind CSS |
| Backend | Python, FastAPI |
| Execution Engine | AsyncIO |
| Database | SQLite, PostgreSQL |
| Charts and Analytics | Recharts |
| Graph Visualization | React Flow |
| Observability | OpenTelemetry |
| SDK | Python, TypeScript |
| API Architecture | REST API |
| Testing | Pytest |
| Containerization | Docker, Docker Compose |

---

## Integration Architecture

Faultline is designed to integrate with existing AI applications
without requiring developers to rebuild their agent orchestration logic.

```mermaid
flowchart TB

    subgraph Frameworks["Agent Frameworks"]
        A["LangGraph"]
        B["CrewAI"]
        C["OpenAI Agents SDK"]
        D["Pydantic AI"]
        E["Custom Agents"]
    end

    subgraph Providers["Model Providers"]
        F["OpenAI"]
        G["Anthropic"]
        H["Gemini"]
        I["OpenAI-Compatible APIs"]
        J["Local Models"]
    end

    Frameworks --> K["Instrumentation"]
    Providers --> K

    K --> L["SDK / OpenTelemetry"]
    L --> M["Faultline Backend"]
    M --> N[("Trace Storage")]
    N --> O["Analysis Engine"]
    O --> P["Developer Dashboard"]
```

Framework integration depends on the available SDK instrumentation
or compatible OpenTelemetry exporters.

---

## Getting Started

### Prerequisites

- Python 3.11 or later
- Node.js 18 or later
- Git
- Docker and Docker Compose for containerized deployment

### Clone the Repository

```bash
git clone https://github.com/ast-haaa/Faultline.git
cd Faultline
```

### Create a Virtual Environment

```bash
python -m venv .venv
```

Activate the virtual environment.

**Windows**

```powershell
.\.venv\Scripts\Activate.ps1
```

**macOS / Linux**

```bash
source .venv/bin/activate
```

### Docker Deployment

Build and start the application using Docker Compose.

```bash
docker compose up --build
```

Stop the application:

```bash
docker compose down
```

### Testing

Run the Python test suite:

```bash
python -m pytest
```

---

## Typical Debugging Workflow

```mermaid
flowchart TD

    A["Integrate Instrumentation"]
    B["Run AI Agent"]
    C["Capture Execution"]
    D["Open Trace Explorer"]
    E{"Unexpected Behavior?"}
    F["Inspect Failed Spans"]
    G["Replay Recorded Execution"]
    H["Modify Agent Logic"]
    I["Compare Executions"]
    J["Validate Behavior"]

    A --> B --> C --> D --> E

    E -->|Yes| F
    E -->|No| J

    F --> G
    G --> H
    H --> I
    I --> E
```

A typical debugging session involves recording an execution,
investigating unexpected behavior, identifying the affected operation,
and comparing execution results after changes are introduced.

---

## Use Cases

| Use Case | Description |
|---|---|
| Agent Debugging | Investigate unexpected decisions and execution failures. |
| Workflow Analysis | Understand dependencies and behavior across multiple agents. |
| Regression Investigation | Compare executions after model, prompt, or workflow changes. |
| Performance Optimization | Identify slow operations and expensive model calls. |
| Cost Monitoring | Understand token consumption and estimated execution costs. |
| Failure Reproduction | Reconstruct supported historical executions. |
| Development and Testing | Inspect agent behavior before deploying changes. |
| AI Reliability | Improve visibility into complex AI-powered systems. |

---

## Design Principles

Faultline is built around four core principles.

**Observability**

Every recorded execution should provide meaningful visibility into
what the agent did and how individual operations contributed to
the final result.

**Reproducibility**

Unexpected behavior should be easier to investigate through recorded
responses, execution states, and replay mechanisms.

**Extensibility**

Developers should be able to integrate existing frameworks, model
providers, and custom agent implementations.

**Developer Experience**

Complex execution data should be accessible through clear
visualizations, structured traces, and intuitive debugging workflows.

---

<div align="center">

**Faultline**

Making AI agent execution observable, inspectable, and reproducible.

</div>

---

## Documentation & Guides

- [SDK Quickstart](SDK_QUICKSTART.md) — Python & TypeScript SDK instrumentation, remote ingestion, and examples
- [Cloud Configuration](CLOUD_CONFIGURATION.md) — `FAULTLINE_MODE=cloud`, GitHub OAuth, PostgreSQL + RLS, and security controls
- [Setup Guide](Setup.md) — local setup, Docker, providers, and troubleshooting

---

## License & Attribution

MIT. See [LICENSE](LICENSE). Built upon the upstream [AgentMesh](https://github.com/raghuece455/AgentMesh) project.

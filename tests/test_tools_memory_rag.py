import pytest

from faultline import (
    Agent,
    MockModelProvider,
    PermissionLevel,
    RetrievalEngine,
    SQLiteMemoryStore,
    SQLiteStore,
    SQLiteVectorStore,
    Task,
    ToolCallRequest,
    ToolRegistry,
    Workflow,
    tool,
)


@pytest.mark.asyncio
async def test_tool_execution_with_human_approval(tmp_path):
    store = SQLiteStore(tmp_path / "faultline.db")

    @tool(
        "sensitive_action",
        "Sensitive action",
        permission=PermissionLevel.SENSITIVE,
        requires_approval=True,
    )
    def sensitive_action(arguments, context):
        return {"ok": True, "value": arguments["value"]}

    async def approve(definition, arguments, context):
        return definition.name == "sensitive_action" and arguments["value"] == "yes"

    provider = MockModelProvider(["tool completed"])
    agent = Agent(
        "operator",
        "Operator",
        "Run approved tools.",
        provider,
        ToolRegistry([sensitive_action]),
        {PermissionLevel.READ, PermissionLevel.SENSITIVE},
    )
    workflow = Workflow("test-tool-approval", store=store)
    workflow.add_agent(agent)
    workflow.add_step(
        "operator",
        Task("run tool", tool_calls=[ToolCallRequest("sensitive_action", {"value": "yes"})]),
    )

    result = await workflow.run(approval_callback=approve)

    assert result.output == "tool completed"
    assert any(event["event_type"] == "tool.finished" for event in store.list_events(result.trace_id))
    assert store.list_audit_logs(result.trace_id)


def test_memory_versions_are_audited(tmp_path):
    store = SQLiteStore(tmp_path / "faultline.db")
    memory = SQLiteMemoryStore(store)

    first = memory.put("agent", "profile", "preference", {"tone": "brief"}, "trace_1")
    second = memory.put("agent", "profile", "preference", {"tone": "detailed"}, "trace_2")

    assert first == 1
    assert second == 2
    assert memory.get("agent", "profile", "preference") == {"tone": "detailed"}
    assert len(memory.versions("agent", "profile", "preference")) == 2
    assert len(store.list_audit_logs()) == 2


@pytest.mark.asyncio
async def test_sqlite_vector_retrieval_is_traced(tmp_path):
    store = SQLiteStore(tmp_path / "faultline.db")
    retriever = RetrievalEngine(SQLiteVectorStore(store), top_k=1)
    await retriever.ingest({"doc.txt": "Tracing records model calls, tools, and retrieved documents."})

    @tool("retrieve", "Retrieve documents")
    async def retrieve(arguments, context):
        results = await retriever.retrieve(str(arguments["query"]), context)
        return [result.to_json() for result in results]

    provider = MockModelProvider(["answer with source"])
    agent = Agent(
        "rag",
        "RAG",
        "Use retrieved sources.",
        provider,
        ToolRegistry([retrieve]),
        {PermissionLevel.READ},
    )
    workflow = Workflow("test-rag", store=store)
    workflow.add_agent(agent)
    workflow.add_step(
        "rag",
        Task("answer", tool_calls=[ToolCallRequest("retrieve", {"query": "retrieved documents"})]),
    )

    result = await workflow.run()

    events = store.list_events(result.trace_id)
    assert result.output == "answer with source"
    assert any(event["event_type"] == "rag.retrieval" for event in events)


@pytest.mark.asyncio
async def test_empty_rag_retrieval_does_not_default_used_in_answer(tmp_path):
    from faultline.otlp import decode_json

    store = SQLiteStore(tmp_path / "faultline.db")
    retriever = RetrievalEngine(SQLiteVectorStore(store), top_k=2)

    @tool("retrieve", "Retrieve documents")
    async def retrieve(arguments, context):
        results = await retriever.retrieve(str(arguments["query"]), context)
        return [result.to_json() for result in results]

    agent = Agent("rag", "RAG", "Answer.", MockModelProvider(["ok"]), ToolRegistry([retrieve]), {PermissionLevel.READ})
    workflow = Workflow("empty-rag", store=store)
    workflow.add_agent(agent)
    workflow.add_step("rag", Task("answer", tool_calls=[ToolCallRequest("retrieve", {"query": "nothing here"})]))
    result = await workflow.run()

    runtime_retrievals = store.list_rag_retrievals(result.trace_id)
    assert len(runtime_retrievals) == 1
    assert runtime_retrievals[0]["chunk_ids"] == []
    assert runtime_retrievals[0]["used_in_answer"] is False

    otlp_payload = decode_json(
        {
            "resourceSpans": [
                {
                    "resource": {"attributes": [{"key": "service.name", "value": {"stringValue": "rag-svc"}}]},
                    "scopeSpans": [
                        {
                            "spans": [
                                {
                                    "traceId": "aaaa1111bbbb2222cccc3333dddd4444",
                                    "spanId": "1111222233334444",
                                    "name": "rag.retrieve empty",
                                    "startTimeUnixNano": "1700000000000000000",
                                    "endTimeUnixNano": "1700000000010000000",
                                    "attributes": [
                                        {"key": "gen_ai.operation.name", "value": {"stringValue": "retrieval"}},
                                        {"key": "gen_ai.data_source.id", "value": {"stringValue": "pinecone"}},
                                        {"key": "gen_ai.retrieval.query.text", "value": {"stringValue": "empty query"}},
                                    ],
                                },
                                {
                                    "traceId": "aaaa1111bbbb2222cccc3333dddd5555",
                                    "spanId": "5555666677778888",
                                    "name": "rag.retrieve explicit_used",
                                    "startTimeUnixNano": "1700000000000000000",
                                    "endTimeUnixNano": "1700000000010000000",
                                    "attributes": [
                                        {"key": "gen_ai.operation.name", "value": {"stringValue": "retrieval"}},
                                        {"key": "gen_ai.data_source.id", "value": {"stringValue": "chroma"}},
                                        {"key": "gen_ai.retrieval.query.text", "value": {"stringValue": "flagged"}},
                                        {"key": "faultline.retrieval.used_in_answer", "value": {"boolValue": True}},
                                    ],
                                },
                            ]
                        }
                    ],
                }
            ]
        }
    )
    store.ingest_spans(otlp_payload)
    default_empty = store.list_rag_retrievals("aaaa1111bbbb2222cccc3333dddd4444")[0]
    explicit_empty = store.list_rag_retrievals("aaaa1111bbbb2222cccc3333dddd5555")[0]
    assert default_empty["used_in_answer"] is False
    assert explicit_empty["used_in_answer"] is True


def test_prompts_grouping_metrics_and_comparison(tmp_path):
    store = SQLiteStore(tmp_path / "faultline.db")

    # Two distinct prompts WITHOUT explicit identifiers under the same agent stay separate.
    unlabelled_a = store.save_prompt_version("trace_u1", "planner", "t1", "sys", "Analyze checkout dropoff")
    unlabelled_b = store.save_prompt_version("trace_u2", "planner", "t2", "sys", "Summarize refund ticket")
    summaries = store.list_prompts()
    assert len(summaries) == 2
    assert all(item["identity_source"] == "content_hash" for item in summaries)
    assert all(item["avg_cost"] is None and item["avg_quality_score"] is None for item in summaries)
    assert unlabelled_a != unlabelled_b

    # Two revisions WITH an explicit prompt_name group together and compare cleanly.
    v1 = store.save_prompt_version(
        "trace_p1",
        "triage",
        "t1",
        "Be concise.",
        "Classify ticket v1",
        metadata={"prompt_name": "support-triage"},
    )
    v2 = store.save_prompt_version(
        "trace_p2",
        "triage",
        "t2",
        "Be concise and cite policy.",
        "Classify ticket v2",
        metadata={"prompt_name": "support-triage"},
    )
    with store._lock:
        store._conn.execute(
            """
            insert into model_calls
            (workspace_id, model_call_id, trace_id, span_id, agent_name, provider, model, status,
             started_at, duration_ms, prompt_version, prompt_tokens, completion_tokens, total_tokens,
             estimated_cost, cost_status, retry_count, metadata_json)
            values
            ('default', 'mc_1', 'trace_p1', 'sp_1', 'triage', 'openai', 'gpt-4o-mini', 'succeeded',
             '2026-10-01T00:00:00+00:00', 120.0, ?, 100, 50, 150, 0.002, 'estimated', 0, '{}'),
            ('default', 'mc_2', 'trace_p2', 'sp_2', 'triage', 'anthropic', 'claude-3-5-sonnet', 'succeeded',
             '2026-10-01T00:01:00+00:00', 180.0, ?, 200, 80, 280, 0.006, 'estimated', 0, '{}')
            """,
            (v1, v2),
        )
        store._conn.commit()
    store.save_evaluation({"trace_id": "trace_p1", "evaluator": "quality", "score": 0.75, "passed": True})
    store.save_evaluation({"trace_id": "trace_p2", "evaluator": "quality", "score": 0.95, "passed": True})

    grouped = next(item for item in store.list_prompts() if item["prompt_name"] == "support-triage")
    assert grouped["identity_source"] == "explicit"
    assert grouped["version_count"] == 2
    assert grouped["usage_count"] == 2
    assert set(grouped["models"]) == {"gpt-4o-mini", "claude-3-5-sonnet"}
    assert grouped["avg_cost"] == pytest.approx(0.004)
    assert grouped["avg_quality_score"] == pytest.approx(0.85)

    versions = store.prompt_versions_for_prompt(v2)
    assert [v["prompt_id"] for v in versions] == [v2, v1]

    diff = store.compare_prompts(v1, v2)
    assert diff["text_changed"] is True
    assert diff["system_changed"] is True
    assert diff["user_changed"] is True
    assert diff["cost_difference"] == pytest.approx(0.004)
    assert diff["token_difference"] == 130
    assert diff["quality_difference"] == pytest.approx(0.2)


def test_list_agents_enriches_runs_framework_environments_and_tool_failures(tmp_path):
    from faultline.otlp import decode_json

    store = SQLiteStore(tmp_path / "faultline.db")
    otlp_payload = decode_json(
        {
            "resourceSpans": [
                {
                    "resource": {
                        "attributes": [
                            {"key": "service.name", "value": {"stringValue": "crawler-svc"}},
                            {"key": "deployment.environment.name", "value": {"stringValue": "staging"}},
                        ]
                    },
                    "scopeSpans": [
                        {
                            "scope": {"name": "openinference.instrumentation.langchain"},
                            "spans": [
                                {
                                    "traceId": "1111aaaa2222bbbb3333cccc4444dddd",
                                    "spanId": "1000000000000001",
                                    "name": "invoke_agent web_crawler",
                                    "startTimeUnixNano": "1700000000000000000",
                                    "endTimeUnixNano": "1700000000500000000",
                                    "status": {"code": 2, "message": "tool timeout"},
                                    "attributes": [
                                        {"key": "gen_ai.operation.name", "value": {"stringValue": "invoke_agent"}},
                                        {"key": "gen_ai.agent.name", "value": {"stringValue": "web_crawler"}},
                                        {"key": "gen_ai.conversation.id", "value": {"stringValue": "sess-agent-1"}},
                                    ],
                                },
                                {
                                    "traceId": "1111aaaa2222bbbb3333cccc4444dddd",
                                    "spanId": "1000000000000002",
                                    "parentSpanId": "1000000000000001",
                                    "name": "execute_tool fetch_url",
                                    "startTimeUnixNano": "1700000000100000000",
                                    "endTimeUnixNano": "1700000000400000000",
                                    "status": {"code": 2, "message": "504 gateway timeout"},
                                    "attributes": [
                                        {"key": "gen_ai.operation.name", "value": {"stringValue": "execute_tool"}},
                                        {"key": "gen_ai.tool.name", "value": {"stringValue": "fetch_url"}},
                                    ],
                                },
                            ],
                        }
                    ],
                }
            ]
        }
    )
    store.ingest_spans(otlp_payload)

    agents = store.list_agents()
    assert len(agents) == 1
    crawler = agents[0]
    assert crawler["agent_name"] == "web_crawler"
    assert crawler["framework"] == "LangChain"
    assert crawler["executions"] == 1
    assert crawler["failed_executions"] == 1
    assert crawler["tool_failures"] == 1
    assert crawler["success_rate"] == pytest.approx(0.0)
    assert crawler["avg_latency_ms"] > 0
    assert crawler["services"] == ["crawler-svc"]
    assert crawler["environments"] == ["staging"]
    assert crawler["session_ids"] == ["sess-agent-1"]
    assert crawler["tools"][0]["tool_name"] == "fetch_url"

    runs = store.list_agent_runs(crawler["agent_id"])
    assert len(runs) == 1
    assert runs[0]["trace_id"] == "1111aaaa2222bbbb3333cccc4444dddd"


def test_prompt_versions_same_timestamp_newest_first(db_url, monkeypatch):
    from faultline.postgres import PostgresConnection
    from faultline.stores import create_store

    # Verify the PostgreSQL adapter translates the rowid tie-breaker to ctid deterministically.
    pg = PostgresConnection.__new__(PostgresConnection)
    pg._primary_keys = {}
    pg._translations = {}
    translated = pg._translate_uncached(
        "select * from prompt_versions where workspace_id = ? and agent = ? order by created_at desc, rowid desc"
    )
    assert (
        translated
        == "select * from prompt_versions where workspace_id = %s and agent = %s order by created_at desc, ctid desc"
    )

    fixed_ts = "2026-10-01T12:00:00.000000+00:00"
    monkeypatch.setattr("faultline.storage.utc_now", lambda: fixed_ts)

    store = create_store(db_url)
    try:
        ids = [
            store.save_prompt_version(
                f"trace_same_{i}",
                "triage",
                f"t{i}",
                f"System v{i}",
                f"User v{i}",
                metadata={"prompt_name": "same-ts-prompt"},
            )
            for i in range(1, 6)
        ]

        versions = store.prompt_versions_for_prompt(ids[-1])
        assert [v["prompt_id"] for v in versions] == list(reversed(ids))
        assert all(v["created_at"] == fixed_ts for v in versions)

        summary = next(item for item in store.list_prompts() if item["prompt_name"] == "same-ts-prompt")
        assert summary["latest_version"] == ids[-1]
    finally:
        store.close()

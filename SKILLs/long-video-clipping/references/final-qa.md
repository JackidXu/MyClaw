# 最终交付 QA：失败即关闭

技术渲染完成不代表可以交付。逐条核验无标题、无字幕、无动效的底片是否与已批准的轻量预检一致，重点检查首尾、接缝和代表帧，不重复第一轮完整内容探索。填写 `$WORK_DIR/成片/editorial_qa.json`。`evidence` 写实际看到/听到的证据，不写“应该没问题”。

```json
{
  "clips": [
    {
      "id": "01",
      "file": "/absolute/path/to/成片/01-example.mp4",
      "content": {
        "status": "pass",
        "joins_played": true,
        "evidence": "无包装观看时能复述唯一收益；开头原话直接提出问题；删除重复后每10–20秒仍有推进；所有接缝已播放，结尾完整"
      },
      "visual": {
        "status": "pass",
        "frame_paths": [
          "/absolute/path/to/check/01-start.jpg",
          "/absolute/path/to/check/01-middle.jpg",
          "/absolute/path/to/check/01-end.jpg"
        ],
        "evidence": "已查看开头、中段、结尾和换位帧；跟踪的是正确发言人而非海报或观众，人物清楚且构图服务本条内容，没有丢失必要演示或多人关系"
      },
      "technical": {
        "status": "pass",
        "evidence": "已核对渲染回执、时长、尺寸、帧率、音轨和技术报告；警告已逐项复核"
      }
    }
  ]
}
```

- 单段无接缝时 `joins_played` 可写 `false`，脚本只强制多段必须播放接缝。
- 每条至少三张实际成片代表帧，明显换位或视觉变化时增加抽帧。
- 内容、视觉或技术确与预检不一致时，记录流程缺陷并回到轻量预检；不把失败项写成 pass，也不直接用正式片反复微调。
- 所有 ID、文件路径必须对应 `production_plan.json` 和 `qa_report.json`。

完成真实审查后执行：

```bash
"$LONG_VIDEO_PYTHON" "$SKILL_DIR/scripts/finalize_qa.py" \
  "$WORK_DIR/production_plan.json" \
  "$WORK_DIR/成片/qa_report.json" \
  "$WORK_DIR/成片/editorial_qa.json" \
  --output "$WORK_DIR/成片/DELIVERY_READY.json"
```

只有生成含 `"status": "ready"` 的 `DELIVERY_READY.json` 才能向用户交付。脚本验证审查链是否完整，不能替代真实观看；伪造证据仍属于不合格交付。

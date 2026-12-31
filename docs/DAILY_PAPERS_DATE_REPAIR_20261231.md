# 每日论文：真实发布日期与抓取状态

原先每天将普通相关度检索结果按抓取日期落库，导致 2009 年历史高引文在 2026 年的“每日论文”中出现。现在使用独立的发布日期检索：按实验室时区选择日，向前七个自然日（含当天），服务端复核准确出版日，按新到旧展示；没有精确日期的记录不冒充新论文。普通文献检索保留相关度语义。

- [OpenAlex 日期筛选](https://help.openalex.org/api/filtering/) 和[排序](https://help.openalex.org/api/sorting/)；[Crossref 官方发布日期过滤](https://www.crossref.org/documentation/retrieve-metadata/rest-api/rest-api-filters/)；[Semantic Scholar API](https://api.semanticscholar.org/api-docs/)。可选服务端 `OPENALEX_API_KEY`，不向浏览器暴露；保留无密钥小规模调用与降级。
- 版本化迁移 0006 只追加字段、索引和抓取状态表；旧记录保留，未验证旧记录不返回到新论文列表。
- 订阅执行针对用户和主题隔离；候选论文跨同一主题上一周摘要去重，当天多个主题合并显示时也去重；成功空结果、尚未抓取、失败/保留已验证记录分别显示。主动刷新可补充后来收录的文献，失败保留已验证结果。抓取结果和状态在同一事务提交。
- 日期源及注入响应的回归覆盖高被引历史文献、未知/未来日期、日期排序、DOI 重复、跨账号/主题、空结果及失败重试。CI 增加隔离 PostgreSQL 中实际迁移和 SQL 验证，不接触生产数据库。Cloud 出网直连三源失败，官方契约与隔离真实解析均验证，真实部署环境网络和配额仍须确认。

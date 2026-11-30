"""自研多维表格引擎。

原先这一块依赖外部 Baserow 实例；现在改成 PostgreSQL 原生实现，
数据留在 labspace 库里，按门户账号隔离，写操作进审计。

模块划分：

* :mod:`app.datatable.fields` —— 字段类型系统与取值规范化
* :mod:`app.datatable.filters` —— 视图筛选 / 排序求值（纯函数）
* :mod:`app.datatable.store` —— 数据库访问
* :mod:`app.datatable.service` —— 领域服务（权限、审计、编排）
* :mod:`app.datatable.router` —— HTTP 接口
"""
from __future__ import annotations

from .router import router

__all__ = ["router"]

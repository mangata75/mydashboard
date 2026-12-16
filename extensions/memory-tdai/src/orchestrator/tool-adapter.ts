/**
 * Tool Adapter - 工具调用适配器
 * 
 * 将编排中的工具调用映射到 TDAI 和 OpenClaw 的现有工具
 */

import type { OpenClawPluginApi } from "openclaw/plugin-sdk/core";

// ============================
// 工具映射表
// ============================

interface ToolMapping {
  /** 编排工具名 */
  orchestratorName: string;
  /** TDAI/OpenClaw 工具名 */
  systemName: string;
  /** 工具类别 */
  category: "file" | "git" | "bash" | "browser" | "search" | "analysis" | "memory";
  /** 参数转换函数 */
  transformParams?: (params: Record<string, any>) => Record<string, any>;
  /** 结果转换函数 */
  transformResult?: (result: any) => any;
}

/** 工具映射表 */
const TOOL_MAPPINGS: ToolMapping[] = [
  // 文件操作
  {
    orchestratorName: "read_file",
    systemName: "read",
    category: "file",
    transformParams: (p) => ({
      file_path: p.path,
      limit: p.limit,
      offset: p.offset
    })
  },
  {
    orchestratorName: "write_file",
    systemName: "write",
    category: "file",
    transformParams: (p) => ({
      file_path: p.path,
      content: p.content
    })
  },
  {
    orchestratorName: "edit_file",
    systemName: "edit",
    category: "file",
    transformParams: (p) => ({
      file_path: p.path,
      old_string: p.oldString,
      new_string: p.newString
    })
  },
  {
    orchestratorName: "list_directory",
    systemName: "ls",
    category: "file",
    transformParams: (p) => ({
      path: p.path
    })
  },
  {
    orchestratorName: "search_files",
    systemName: "search",
    category: "search",
    transformParams: (p) => ({
      regex: p.pattern,
      path: p.path || "."
    })
  },
  
  // Git 操作
  {
    orchestratorName: "git_status",
    systemName: "git_status",
    category: "git",
    transformParams: () => ({})
  },
  {
    orchestratorName: "git_diff",
    systemName: "git_diff",
    category: "git",
    transformParams: (p) => ({
      file_path: p.filePath
    })
  },
  {
    orchestratorName: "git_log",
    systemName: "git_log",
    category: "git",
    transformParams: (p) => ({
      limit: p.limit || 10
    })
  },
  
  // Bash 命令
  {
    orchestratorName: "bash",
    systemName: "bash",
    category: "bash",
    transformParams: (p) => ({
      command: p.command,
      timeout: p.timeout || 60000
    })
  },
  
  // TDAI 记忆工具
  {
    orchestratorName: "memory_search",
    systemName: "tdai_memory_search",
    category: "memory",
    transformParams: (p) => ({
      query: p.query,
      limit: p.limit || 5
    })
  },
  {
    orchestratorName: "conversation_search",
    systemName: "tdai_conversation_search",
    category: "memory",
    transformParams: (p) => ({
      query: p.query,
      limit: p.limit || 5
    })
  },
  
  // 浏览器
  {
    orchestratorName: "browser_open",
    systemName: "browser_open",
    category: "browser",
    transformParams: (p) => ({
      url: p.url
    })
  },
  {
    orchestratorName: "web_search",
    systemName: "web_search",
    category: "search",
    transformParams: (p) => ({
      query: p.query
    })
  },
  
  // 代码分析
  {
    orchestratorName: "analyze_code",
    systemName: "analyze",
    category: "analysis",
    transformParams: (p) => ({
      file_path: p.filePath,
      code: p.code
    })
  },
  {
    orchestratorName: "run_tests",
    systemName: "bash",
    category: "bash",
    transformParams: (p) => ({
      command: p.testPath 
        ? `npm test -- ${p.testPath}` 
        : (p.pattern 
          ? `npm test -- --grep "${p.pattern}"` 
          : "npm test"),
      timeout: 300000
    })
  }
];

// ============================
// Tool Adapter 类
// ============================

export class ToolAdapter {
  private api?: OpenClawPluginApi;
  private toolCache: Map<string, any> = new Map();
  private mappingCache: Map<string, ToolMapping> = new Map();

  constructor(api?: OpenClawPluginApi) {
    this.api = api;
    this.buildMappingCache();
  }

  /**
   * 构建映射缓存
   */
  private buildMappingCache(): void {
    for (const mapping of TOOL_MAPPINGS) {
      this.mappingCache.set(mapping.orchestratorName, mapping);
    }
  }

  /**
   * 检查工具是否可用
   */
  hasTool(orchestratorToolName: string): boolean {
    return this.mappingCache.has(orchestratorToolName);
  }

  /**
   * 获取所有可用工具
   */
  listTools(): string[] {
    return Array.from(this.mappingCache.keys());
  }

  /**
   * 执行工具
   */
  async execute(
    orchestratorToolName: string,
    params: Record<string, any>
  ): Promise<any> {
    const mapping = this.mappingCache.get(orchestratorToolName);
    
    if (!mapping) {
      throw new Error(`Unknown tool: ${orchestratorToolName}`);
    }

    // 转换参数
    const transformedParams = mapping.transformParams 
      ? mapping.transformParams(params)
      : params;

    // 注入依赖结果（如果有）
    const paramsWithDeps = this.injectDependencyResults(transformedParams, params);

    // 执行工具
    let result: any;
    
    try {
      switch (mapping.category) {
        case "file":
          result = await this.executeFileTool(mapping.systemName, paramsWithDeps);
          break;
        case "git":
          result = await this.executeGitTool(mapping.systemName, paramsWithDeps);
          break;
        case "bash":
          result = await this.executeBashTool(mapping.systemName, paramsWithDeps);
          break;
        case "memory":
          result = await this.executeMemoryTool(mapping.systemName, paramsWithDeps);
          break;
        case "browser":
          result = await this.executeBrowserTool(mapping.systemName, paramsWithDeps);
          break;
        case "search":
          result = await this.executeSearchTool(mapping.systemName, paramsWithDeps);
          break;
        case "analysis":
          result = await this.executeAnalysisTool(mapping.systemName, paramsWithDeps);
          break;
        default:
          throw new Error(`Unknown tool category: ${mapping.category}`);
      }

      // 转换结果
      return mapping.transformResult 
        ? mapping.transformResult(result)
        : result;

    } catch (error) {
      throw new Error(
        `Tool execution failed: ${orchestratorToolName} -> ${mapping.systemName}: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  }

  /**
   * 注入依赖结果到参数
   */
  private injectDependencyResults(
    transformedParams: Record<string, any>,
    originalParams: Record<string, any>
  ): Record<string, any> {
    const params = { ...transformedParams };
    
    // 检查是否有依赖结果
    if (originalParams._dependencies) {
      // 处理依赖结果的引用
      for (const [key, value] of Object.entries(params)) {
        if (typeof value === "string" && value.startsWith("${") && value.endsWith("}")) {
          const depRef = value.slice(2, -1); // ${step1.output} -> step1.output
          const depValue = this.resolveDependencyRef(depRef, originalParams._dependencies);
          if (depValue !== undefined) {
            params[key] = depValue;
          }
        }
      }
    }
    
    return params;
  }

  /**
   * 解析依赖引用
   */
  private resolveDependencyRef(ref: string, dependencies: Record<string, any>): any {
    const parts = ref.split(".");
    let value = dependencies;
    
    for (const part of parts) {
      if (value && typeof value === "object") {
        value = value[part];
      } else {
        return undefined;
      }
    }
    
    return value;
  }

  // ============================
  // 各类工具执行
  // ============================

  /**
   * 执行文件工具
   */
  private async executeFileTool(toolName: string, params: any): Promise<any> {
    // 使用 OpenClaw 的文件工具
    if (this.api?.tools?.[toolName]) {
      return await this.api.tools[toolName](params);
    }
    
    // 降级到 Node.js fs
    const fs = await import("node:fs/promises");
    
    switch (toolName) {
      case "read":
        const content = await fs.readFile(params.file_path, "utf-8");
        const lines = content.split("\n");
        const limit = params.limit || lines.length;
        const offset = params.offset || 0;
        return {
          content: lines.slice(offset, offset + limit).join("\n"),
          total_lines: lines.length
        };
        
      case "write":
        await fs.writeFile(params.file_path, params.content, "utf-8");
        return { success: true, path: params.file_path };
        
      case "edit":
        const fileContent = await fs.readFile(params.file_path, "utf-8");
        const newContent = fileContent.replace(params.old_string, params.new_string);
        await fs.writeFile(params.file_path, newContent, "utf-8");
        return { success: true, path: params.file_path };
        
      case "ls":
        const entries = await fs.readdir(params.path, { withFileTypes: true });
        return {
          path: params.path,
          entries: entries.map(e => ({
            name: e.name,
            type: e.isDirectory() ? "directory" : "file"
          }))
        };
        
      default:
        throw new Error(`Unknown file tool: ${toolName}`);
    }
  }

  /**
   * 执行 Git 工具
   */
  private async executeGitTool(toolName: string, params: any): Promise<any> {
    const { exec } = await import("node:child_process");
    const { promisify } = await import("node:util");
    const execAsync = promisify(exec);
    
    let command: string;
    
    switch (toolName) {
      case "git_status":
        command = "git status --porcelain";
        break;
      case "git_diff":
        command = params.file_path 
          ? `git diff -- "${params.file_path}"`
          : "git diff";
        break;
      case "git_log":
        command = `git log --oneline -${params.limit || 10}`;
        break;
      default:
        throw new Error(`Unknown git tool: ${toolName}`);
    }
    
    const { stdout, stderr } = await execAsync(command, { timeout: 30000 });
    return {
      output: stdout,
      error: stderr || null
    };
  }

  /**
   * 执行 Bash 工具
   */
  private async executeBashTool(toolName: string, params: any): Promise<any> {
    const { exec } = await import("node:child_process");
    const { promisify } = await import("node:util");
    const execAsync = promisify(exec);
    
    const { stdout, stderr } = await execAsync(params.command, {
      timeout: params.timeout || 60000
    });
    
    return {
      output: stdout,
      error: stderr || null,
      exit_code: 0
    };
  }

  /**
   * 执行记忆工具
   */
  private async executeMemoryTool(toolName: string, params: any): Promise<any> {
    // 这里需要调用 TDAI 的记忆搜索功能
    // 简化实现，实际应该调用 memory-tdai 的工具
    return {
      query: params.query,
      results: [],
      message: "Memory search placeholder - integrate with actual TDAI tools"
    };
  }

  /**
   * 执行浏览器工具
   */
  private async executeBrowserTool(toolName: string, params: any): Promise<any> {
    // 使用 agent-browser skill
    return {
      url: params.url,
      message: "Browser tool placeholder - integrate with agent-browser"
    };
  }

  /**
   * 执行搜索工具
   */
  private async executeSearchTool(toolName: string, params: any): Promise<any> {
    // 使用 web_search 或 tavily-search
    return {
      query: params.query,
      results: [],
      message: "Search tool placeholder - integrate with search skills"
    };
  }

  /**
   * 执行分析工具
   */
  private async executeAnalysisTool(toolName: string, params: any): Promise<any> {
    // 调用 LLM 进行代码分析
    return {
      file_path: params.file_path,
      analysis: "Analysis placeholder - call LLM for actual analysis"
    };
  }
}

// ============================
// 便捷函数
// ============================

/**
 * 创建工具适配器
 */
export function createToolAdapter(api?: OpenClawPluginApi): ToolAdapter {
  return new ToolAdapter(api);
}

/**
 * 快速执行工具
 */
export async function executeTool(
  toolName: string,
  params: Record<string, any>,
  api?: OpenClawPluginApi
): Promise<any> {
  const adapter = new ToolAdapter(api);
  return adapter.execute(toolName, params);
}

// ============================
// 导出
// ============================

export default ToolAdapter;
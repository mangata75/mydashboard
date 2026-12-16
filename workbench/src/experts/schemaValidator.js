/**
 * v2 P3：schema 契约校验器（专家是发布物）
 *
 * 支持 JSON Schema 子集（刻意不引 ajv 等外部依赖，够用即止）：
 *   type: object | string | number | boolean | array | null
 *   properties / required / items / enum
 *   minLength / maxLength / minimum / maximum
 *
 * 返回 {valid, errors: [{path, message}]} —— 违规不静默：调用方据此 400 或标记。
 */

/**
 * 校验数据是否符合 schema（子集）
 * @param {*} data
 * @param {object} schema - JSON Schema 子集
 * @param {string} [path] - 当前路径（错误定位用）
 * @returns {{valid: boolean, errors: Array<{path: string, message: string}>}}
 */
export function validateSchema(data, schema, path = '$') {
  const errors = [];
  _validate(data, schema, path, errors);
  return { valid: errors.length === 0, errors };
}

function _validate(data, schema, path, errors) {
  if (!schema || typeof schema !== 'object') return;

  // type
  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    const ok = types.some(t => _matchesType(data, t));
    if (!ok) {
      errors.push({ path, message: `类型应为 ${types.join('|')}，实际 ${_typeOf(data)}` });
      return;   // 类型不对，后续约束无意义
    }
  }

  // enum
  if (Array.isArray(schema.enum) && !schema.enum.some(v => JSON.stringify(v) === JSON.stringify(data))) {
    errors.push({ path, message: `值必须是 ${JSON.stringify(schema.enum)} 之一` });
  }

  // 字符串约束
  if (typeof data === 'string') {
    if (schema.minLength !== undefined && data.length < schema.minLength) {
      errors.push({ path, message: `长度 ${data.length} < minLength ${schema.minLength}` });
    }
    if (schema.maxLength !== undefined && data.length > schema.maxLength) {
      errors.push({ path, message: `长度 ${data.length} > maxLength ${schema.maxLength}` });
    }
  }

  // 数值约束
  if (typeof data === 'number') {
    if (schema.minimum !== undefined && data < schema.minimum) {
      errors.push({ path, message: `值 ${data} < minimum ${schema.minimum}` });
    }
    if (schema.maximum !== undefined && data > schema.maximum) {
      errors.push({ path, message: `值 ${data} > maximum ${schema.maximum}` });
    }
  }

  // 对象约束
  if (_matchesType(data, 'object') && data !== null) {
    if (Array.isArray(schema.required)) {
      for (const key of schema.required) {
        if (!(key in data)) {
          errors.push({ path, message: `缺少必填字段 "${key}"` });
        }
      }
    }
    if (schema.properties) {
      for (const [key, subSchema] of Object.entries(schema.properties)) {
        if (key in data) {
          _validate(data[key], subSchema, `${path}.${key}`, errors);
        }
      }
    }
  }

  // 数组约束
  if (Array.isArray(data)) {
    if (schema.minItems !== undefined && data.length < schema.minItems) {
      errors.push({ path, message: `元素数 ${data.length} < minItems ${schema.minItems}` });
    }
    if (schema.maxItems !== undefined && data.length > schema.maxItems) {
      errors.push({ path, message: `元素数 ${data.length} > maxItems ${schema.maxItems}` });
    }
    if (schema.items) {
      data.forEach((item, i) => _validate(item, schema.items, `${path}[${i}]`, errors));
    }
  }
}

function _matchesType(data, type) {
  switch (type) {
    case 'object':  return typeof data === 'object' && data !== null && !Array.isArray(data);
    case 'array':   return Array.isArray(data);
    case 'string':  return typeof data === 'string';
    case 'number':  return typeof data === 'number' && Number.isFinite(data);
    case 'integer': return typeof data === 'number' && Number.isInteger(data);
    case 'boolean': return typeof data === 'boolean';
    case 'null':    return data === null;
    default:        return true;   // 未知类型不拦（宽松）
  }
}

function _typeOf(data) {
  if (data === null) return 'null';
  if (Array.isArray(data)) return 'array';
  return typeof data;
}

/**
 * 尝试把 LLM 文本输出解析为 JSON（先剥 markdown 代码围栏）
 * @returns {{ok: true, data: object} | {ok: false, error: string}}
 */
export function tryParseJsonOutput(text) {
  if (typeof text !== 'string') return { ok: false, error: '输出不是字符串' };
  let t = text.trim();
  // 剥 ```json ... ``` 围栏
  const fence = t.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
  if (fence) t = fence[1];
  try {
    return { ok: true, data: JSON.parse(t) };
  } catch (e) {
    return { ok: false, error: `JSON 解析失败: ${e.message}` };
  }
}

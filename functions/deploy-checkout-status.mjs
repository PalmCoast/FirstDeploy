// node_modules/@netlify/runtime-utils/dist/main.js
var getString = (input) => typeof input === "string" ? input : JSON.stringify(input);
var base64Decode = globalThis.Buffer ? (input) => Buffer.from(input, "base64").toString() : (input) => atob(input);
var base64Encode = globalThis.Buffer ? (input) => Buffer.from(getString(input)).toString("base64") : (input) => btoa(getString(input));
var getEnvironment = () => {
  const { Deno, Netlify, process: process2 } = globalThis;
  return Netlify?.env ?? Deno?.env ?? {
    delete: (key) => delete process2?.env[key],
    get: (key) => process2?.env[key],
    has: (key) => Boolean(process2?.env[key]),
    set: (key, value) => {
      if (process2?.env) {
        process2.env[key] = value;
      }
    },
    toObject: () => process2?.env ?? {}
  };
};

// node_modules/@netlify/otel/dist/main.js
var GET_TRACER = "__netlify__getTracer";
var getTracer = (name, version) => {
  return globalThis[GET_TRACER]?.(name, version);
};
function withActiveSpan(tracer, name, optionsOrFn, contextOrFn, fn) {
  const func = typeof contextOrFn === "function" ? contextOrFn : typeof optionsOrFn === "function" ? optionsOrFn : fn;
  if (!func) {
    throw new Error("function to execute with active span is missing");
  }
  if (!tracer) {
    return func();
  }
  return tracer.withActiveSpan(name, optionsOrFn, contextOrFn, func);
}

// node_modules/@netlify/blobs/dist/chunk-FWVYH726.js
var getEnvironmentContext = () => {
  const context = globalThis.netlifyBlobsContext || getEnvironment().get("NETLIFY_BLOBS_CONTEXT");
  if (typeof context !== "string" || !context) {
    return {};
  }
  const data = base64Decode(context);
  try {
    return JSON.parse(data);
  } catch {
  }
  return {};
};
var MissingBlobsEnvironmentError = class extends Error {
  constructor(requiredProperties) {
    super(
      `The environment has not been configured to use Netlify Blobs. To use it manually, supply the following properties when creating a store: ${requiredProperties.join(
        ", "
      )}`
    );
    this.name = "MissingBlobsEnvironmentError";
  }
};
var BASE64_PREFIX = "b64;";
var METADATA_HEADER_INTERNAL = "x-amz-meta-user";
var METADATA_HEADER_EXTERNAL = "netlify-blobs-metadata";
var METADATA_MAX_SIZE = 2 * 1024;
var encodeMetadata = (metadata) => {
  if (!metadata) {
    return null;
  }
  const encodedObject = base64Encode(JSON.stringify(metadata));
  const payload = `b64;${encodedObject}`;
  if (METADATA_HEADER_EXTERNAL.length + payload.length > METADATA_MAX_SIZE) {
    throw new Error("Metadata object exceeds the maximum size");
  }
  return payload;
};
var decodeMetadata = (header) => {
  if (!header?.startsWith(BASE64_PREFIX)) {
    return {};
  }
  const encodedData = header.slice(BASE64_PREFIX.length);
  const decodedData = base64Decode(encodedData);
  const metadata = JSON.parse(decodedData);
  return metadata;
};
var getMetadataFromResponse = (response) => {
  if (!response.headers) {
    return {};
  }
  const value = response.headers.get(METADATA_HEADER_EXTERNAL) || response.headers.get(METADATA_HEADER_INTERNAL);
  try {
    return decodeMetadata(value);
  } catch {
    throw new Error(
      "An internal error occurred while trying to retrieve the metadata for an entry. Please try updating to the latest version of the Netlify Blobs client."
    );
  }
};
var NF_ERROR = "x-nf-error";
var NF_REQUEST_ID = "x-nf-request-id";
var DEPLOY_STORE_PREFIX = "deploy:";
var SITE_STORE_PREFIX = "site:";
var isDeniedWrite = (res, { method, storeName }) => (res.status === 401 || res.status === 403) && (method === "put" || method === "delete") && storeName !== void 0 && !storeName.startsWith(DEPLOY_STORE_PREFIX);
var blobsErrorMessage = (res, context) => {
  let details = res.headers.get(NF_ERROR) || `${res.status} status code`;
  if (res.headers.has(NF_REQUEST_ID)) {
    details += `, ID: ${res.headers.get(NF_REQUEST_ID)}`;
  }
  if (isDeniedWrite(res, context)) {
    const storeName = context.storeName?.startsWith(SITE_STORE_PREFIX) ? context.storeName.slice(SITE_STORE_PREFIX.length) : context.storeName;
    return `Netlify Blobs could not write to store '${storeName}' (${details}). Builds and build plugins can only write to deploy-specific stores: use 'getDeployStore' instead of 'getStore', or pass a 'token' with write access to the store. If this code is not running in a build, check that the token and site ID are valid. See https://docs.netlify.com/build/data-and-storage/netlify-blobs/#deploy-specific-stores`;
  }
  return `Netlify Blobs has generated an internal error (${details})`;
};
var BlobsInternalError = class extends Error {
  constructor(res, context = {}) {
    super(blobsErrorMessage(res, context));
    this.name = "BlobsInternalError";
  }
};
var collectIterator = async (iterator) => {
  const result = [];
  for await (const item of iterator) {
    result.push(item);
  }
  return result;
};
function withSpan(span, name, fn) {
  if (span) return fn(span);
  return withActiveSpan(getTracer(), name, (span2) => {
    return fn(span2);
  });
}
var BlobsConsistencyError = class extends Error {
  constructor() {
    super(
      `Netlify Blobs has failed to perform a read using strong consistency because the environment has not been configured with a 'uncachedEdgeURL' property`
    );
    this.name = "BlobsConsistencyError";
  }
};
var regions = {
  "us-east-1": true,
  "us-east-2": true,
  "eu-central-1": true,
  "ap-southeast-1": true,
  "ap-southeast-2": true
};
var isValidRegion = (input) => Object.keys(regions).includes(input);
var InvalidBlobsRegionError = class extends Error {
  constructor(region) {
    super(
      `${region} is not a supported Netlify Blobs region. Supported values are: ${Object.keys(regions).join(", ")}.`
    );
    this.name = "InvalidBlobsRegionError";
  }
};
var DEFAULT_RETRY_DELAY = getEnvironment().get("NODE_ENV") === "test" ? 1 : 5e3;
var MIN_RETRY_DELAY = 1e3;
var MAX_RETRY = 5;
var RATE_LIMIT_HEADER = "X-RateLimit-Reset";
var fetchAndRetry = async (fetch2, url, options, attemptsLeft = MAX_RETRY) => {
  try {
    const res = await fetch2(url, options);
    if (attemptsLeft > 0 && (res.status === 429 || res.status >= 500)) {
      const delay = getDelay(res.headers.get(RATE_LIMIT_HEADER));
      await sleep(delay);
      return fetchAndRetry(fetch2, url, options, attemptsLeft - 1);
    }
    return res;
  } catch (error) {
    if (attemptsLeft === 0) {
      throw error;
    }
    const delay = getDelay();
    await sleep(delay);
    return fetchAndRetry(fetch2, url, options, attemptsLeft - 1);
  }
};
var getDelay = (rateLimitReset) => {
  if (!rateLimitReset) {
    return DEFAULT_RETRY_DELAY;
  }
  return Math.max(Number(rateLimitReset) * 1e3 - Date.now(), MIN_RETRY_DELAY);
};
var sleep = (ms) => new Promise((resolve) => {
  setTimeout(resolve, ms);
});
var SIGNED_URL_ACCEPT_HEADER = "application/json;type=signed-url";
var Client = class {
  constructor({ apiURL, consistency, edgeURL, fetch: fetch2, region, siteID, token, uncachedEdgeURL }) {
    this.apiURL = apiURL;
    this.consistency = consistency ?? "eventual";
    this.edgeURL = edgeURL;
    this.fetch = fetch2 ?? globalThis.fetch;
    this.region = region;
    this.siteID = siteID;
    this.token = token;
    this.uncachedEdgeURL = uncachedEdgeURL;
    if (!this.fetch) {
      throw new Error(
        "Netlify Blobs could not find a `fetch` client in the global scope. You can either update your runtime to a version that includes `fetch` (like Node.js 18.0.0 or above), or you can supply your own implementation using the `fetch` property."
      );
    }
  }
  async getFinalRequest({
    consistency: opConsistency,
    key,
    metadata,
    method,
    parameters = {},
    storeName
  }) {
    const encodedMetadata = encodeMetadata(metadata);
    const consistency = opConsistency ?? this.consistency;
    let urlPath = `/${this.siteID}`;
    if (storeName) {
      urlPath += `/${storeName}`;
    }
    if (key) {
      urlPath += `/${key}`;
    }
    if (this.edgeURL) {
      if (consistency === "strong" && !this.uncachedEdgeURL) {
        throw new BlobsConsistencyError();
      }
      const headers = {
        authorization: `Bearer ${this.token}`
      };
      if (encodedMetadata) {
        headers[METADATA_HEADER_INTERNAL] = encodedMetadata;
      }
      if (this.region) {
        urlPath = `/region:${this.region}${urlPath}`;
      }
      const url2 = new URL(urlPath, consistency === "strong" ? this.uncachedEdgeURL : this.edgeURL);
      for (const key2 in parameters) {
        url2.searchParams.set(key2, parameters[key2]);
      }
      return {
        headers,
        url: url2.toString()
      };
    }
    const apiHeaders = { authorization: `Bearer ${this.token}` };
    const url = new URL(`/api/v1/blobs${urlPath}`, this.apiURL ?? "https://api.netlify.com");
    for (const key2 in parameters) {
      url.searchParams.set(key2, parameters[key2]);
    }
    if (this.region) {
      url.searchParams.set("region", this.region);
    }
    if (storeName === void 0 || key === void 0) {
      return {
        headers: apiHeaders,
        url: url.toString()
      };
    }
    if (encodedMetadata) {
      apiHeaders[METADATA_HEADER_EXTERNAL] = encodedMetadata;
    }
    if (method === "head" || method === "delete") {
      return {
        headers: apiHeaders,
        url: url.toString()
      };
    }
    const res = await this.fetch(url.toString(), {
      headers: { ...apiHeaders, accept: SIGNED_URL_ACCEPT_HEADER },
      method
    });
    if (res.status !== 200) {
      throw new BlobsInternalError(res, { method, storeName });
    }
    const { url: signedURL } = await res.json();
    const userHeaders = encodedMetadata ? { [METADATA_HEADER_INTERNAL]: encodedMetadata } : void 0;
    return {
      headers: userHeaders,
      url: signedURL
    };
  }
  async makeRequest({
    body,
    conditions = {},
    consistency,
    headers: extraHeaders,
    key,
    metadata,
    method,
    parameters,
    storeName
  }) {
    const { headers: baseHeaders = {}, url } = await this.getFinalRequest({
      consistency,
      key,
      metadata,
      method,
      parameters,
      storeName
    });
    const headers = {
      ...baseHeaders,
      ...extraHeaders
    };
    if (method === "put") {
      headers["cache-control"] = "max-age=0, stale-while-revalidate=60";
    }
    if ("onlyIfMatch" in conditions && conditions.onlyIfMatch) {
      headers["if-match"] = conditions.onlyIfMatch;
    } else if ("onlyIfNew" in conditions && conditions.onlyIfNew) {
      headers["if-none-match"] = "*";
    }
    const options = {
      body,
      headers,
      method
    };
    if (body instanceof ReadableStream) {
      options.duplex = "half";
    }
    return fetchAndRetry(this.fetch, url, options);
  }
};
var getClientOptions = (options, contextOverride) => {
  const context = contextOverride ?? getEnvironmentContext();
  const siteID = context.siteID ?? options.siteID;
  const token = context.token ?? options.token;
  if (!siteID || !token) {
    throw new MissingBlobsEnvironmentError(["siteID", "token"]);
  }
  if (options.region !== void 0 && !isValidRegion(options.region)) {
    throw new InvalidBlobsRegionError(options.region);
  }
  const clientOptions = {
    apiURL: context.apiURL ?? options.apiURL,
    consistency: options.consistency,
    edgeURL: context.edgeURL ?? options.edgeURL,
    fetch: options.fetch,
    region: options.region,
    siteID,
    token,
    uncachedEdgeURL: context.uncachedEdgeURL ?? options.uncachedEdgeURL
  };
  return clientOptions;
};

// node_modules/@netlify/blobs/dist/main.js
var LEGACY_STORE_INTERNAL_PREFIX = "netlify-internal/legacy-namespace/";
var STATUS_OK = 200;
var STATUS_PRE_CONDITION_FAILED = 412;
var Store = class _Store {
  constructor(options) {
    this.client = options.client;
    if ("deployID" in options) {
      _Store.validateDeployID(options.deployID);
      let name = DEPLOY_STORE_PREFIX + options.deployID;
      if (options.name) {
        name += `:${options.name}`;
      }
      this.name = name;
    } else if (options.name.startsWith(LEGACY_STORE_INTERNAL_PREFIX)) {
      const storeName = options.name.slice(LEGACY_STORE_INTERNAL_PREFIX.length);
      _Store.validateStoreName(storeName);
      this.name = storeName;
    } else {
      _Store.validateStoreName(options.name);
      this.name = SITE_STORE_PREFIX + options.name;
    }
  }
  async delete(key) {
    const res = await this.client.makeRequest({ key, method: "delete", storeName: this.name });
    if (![200, 204, 404].includes(res.status)) {
      throw new BlobsInternalError(res, { method: "delete", storeName: this.name });
    }
  }
  async deleteAll() {
    let totalDeletedBlobs = 0;
    let hasMore = true;
    while (hasMore) {
      const res = await this.client.makeRequest({ method: "delete", storeName: this.name });
      if (res.status !== 200) {
        throw new BlobsInternalError(res, { method: "delete", storeName: this.name });
      }
      const data = await res.json();
      if (typeof data.blobs_deleted !== "number") {
        throw new BlobsInternalError(res);
      }
      totalDeletedBlobs += data.blobs_deleted;
      hasMore = typeof data.has_more === "boolean" && data.has_more;
    }
    return {
      deletedBlobs: totalDeletedBlobs
    };
  }
  async get(key, options) {
    return withSpan(options?.span, "blobs.get", async (span) => {
      const { consistency, type } = options ?? {};
      span?.setAttributes({
        "blobs.store": this.name,
        "blobs.key": key,
        "blobs.type": type,
        "blobs.method": "GET",
        "blobs.consistency": consistency
      });
      const res = await this.client.makeRequest({
        consistency,
        key,
        method: "get",
        storeName: this.name
      });
      span?.setAttributes({
        "blobs.response.body.size": res.headers.get("content-length") ?? void 0,
        "blobs.response.status": res.status
      });
      if (res.status === 404) {
        return null;
      }
      if (res.status !== 200) {
        throw new BlobsInternalError(res);
      }
      if (type === void 0 || type === "text") {
        return res.text();
      }
      if (type === "arrayBuffer") {
        return res.arrayBuffer();
      }
      if (type === "blob") {
        return res.blob();
      }
      if (type === "json") {
        return res.json();
      }
      if (type === "stream") {
        return res.body;
      }
      throw new BlobsInternalError(res);
    });
  }
  async getMetadata(key, options = {}) {
    return withSpan(options?.span, "blobs.getMetadata", async (span) => {
      span?.setAttributes({
        "blobs.store": this.name,
        "blobs.key": key,
        "blobs.method": "HEAD",
        "blobs.consistency": options.consistency
      });
      const res = await this.client.makeRequest({
        consistency: options.consistency,
        key,
        method: "head",
        storeName: this.name
      });
      span?.setAttributes({
        "blobs.response.status": res.status
      });
      if (res.status === 404) {
        return null;
      }
      if (res.status !== 200 && res.status !== 304) {
        throw new BlobsInternalError(res);
      }
      const etag = res?.headers.get("etag") ?? void 0;
      const metadata = getMetadataFromResponse(res);
      const result = {
        etag,
        metadata
      };
      return result;
    });
  }
  async getWithMetadata(key, options) {
    return withSpan(options?.span, "blobs.getWithMetadata", async (span) => {
      const { consistency, etag: requestETag, type } = options ?? {};
      const headers = requestETag ? { "if-none-match": requestETag } : void 0;
      span?.setAttributes({
        "blobs.store": this.name,
        "blobs.key": key,
        "blobs.method": "GET",
        "blobs.consistency": options?.consistency,
        "blobs.type": type,
        "blobs.request.etag": requestETag
      });
      const res = await this.client.makeRequest({
        consistency,
        headers,
        key,
        method: "get",
        storeName: this.name
      });
      const responseETag = res?.headers.get("etag") ?? void 0;
      span?.setAttributes({
        "blobs.response.body.size": res.headers.get("content-length") ?? void 0,
        "blobs.response.etag": responseETag,
        "blobs.response.status": res.status
      });
      if (res.status === 404) {
        return null;
      }
      if (res.status !== 200 && res.status !== 304) {
        throw new BlobsInternalError(res);
      }
      const metadata = getMetadataFromResponse(res);
      const result = {
        etag: responseETag,
        metadata
      };
      if (res.status === 304 && requestETag) {
        return { data: null, ...result };
      }
      if (type === void 0 || type === "text") {
        return { data: await res.text(), ...result };
      }
      if (type === "arrayBuffer") {
        return { data: await res.arrayBuffer(), ...result };
      }
      if (type === "blob") {
        return { data: await res.blob(), ...result };
      }
      if (type === "json") {
        return { data: await res.json(), ...result };
      }
      if (type === "stream") {
        return { data: res.body, ...result };
      }
      throw new Error(`Invalid 'type' property: ${type}. Expected: arrayBuffer, blob, json, stream, or text.`);
    });
  }
  list(options = {}) {
    return withSpan(options.span, "blobs.list", (span) => {
      span?.setAttributes({
        "blobs.store": this.name,
        "blobs.method": "GET",
        "blobs.list.paginate": options.paginate ?? false
      });
      const iterator = this.getListIterator(options);
      if (options.paginate) {
        return iterator;
      }
      return collectIterator(iterator).then(
        (items) => items.reduce(
          (acc, item) => ({
            blobs: [...acc.blobs, ...item.blobs],
            directories: [...acc.directories, ...item.directories]
          }),
          { blobs: [], directories: [] }
        )
      );
    });
  }
  async set(key, data, options = {}) {
    return withSpan(options.span, "blobs.set", async (span) => {
      span?.setAttributes({
        "blobs.store": this.name,
        "blobs.key": key,
        "blobs.method": "PUT",
        "blobs.data.size": typeof data == "string" ? data.length : data instanceof Blob ? data.size : data.byteLength,
        "blobs.data.type": typeof data == "string" ? "string" : data instanceof Blob ? "blob" : "arrayBuffer",
        "blobs.atomic": Boolean(options.onlyIfMatch ?? options.onlyIfNew)
      });
      _Store.validateKey(key);
      const conditions = _Store.getConditions(options);
      const res = await this.client.makeRequest({
        conditions,
        body: data,
        key,
        metadata: options.metadata,
        method: "put",
        storeName: this.name
      });
      const etag = res.headers.get("etag") ?? "";
      span?.setAttributes({
        "blobs.response.etag": etag,
        "blobs.response.status": res.status
      });
      if (conditions) {
        return res.status === STATUS_PRE_CONDITION_FAILED ? { modified: false } : { etag, modified: true };
      }
      if (res.status === STATUS_OK) {
        return {
          etag,
          modified: true
        };
      }
      throw new BlobsInternalError(res, { method: "put", storeName: this.name });
    });
  }
  async setJSON(key, data, options = {}) {
    return withSpan(options.span, "blobs.setJSON", async (span) => {
      span?.setAttributes({
        "blobs.store": this.name,
        "blobs.key": key,
        "blobs.method": "PUT",
        "blobs.data.type": "json",
        "blobs.atomic": Boolean(options.onlyIfMatch ?? options.onlyIfNew)
      });
      _Store.validateKey(key);
      const conditions = _Store.getConditions(options);
      const payload = JSON.stringify(data);
      const headers = {
        "content-type": "application/json"
      };
      const res = await this.client.makeRequest({
        conditions,
        body: payload,
        headers,
        key,
        metadata: options.metadata,
        method: "put",
        storeName: this.name
      });
      const etag = res.headers.get("etag") ?? "";
      span?.setAttributes({
        "blobs.response.etag": etag,
        "blobs.response.status": res.status
      });
      if (conditions) {
        return res.status === STATUS_PRE_CONDITION_FAILED ? { modified: false } : { etag, modified: true };
      }
      if (res.status === STATUS_OK) {
        return {
          etag,
          modified: true
        };
      }
      throw new BlobsInternalError(res, { method: "put", storeName: this.name });
    });
  }
  static formatListResultBlob(result) {
    if (!result.key) {
      return null;
    }
    return {
      etag: result.etag,
      key: result.key
    };
  }
  static getConditions(options) {
    if ("onlyIfMatch" in options && "onlyIfNew" in options) {
      throw new Error(
        `The 'onlyIfMatch' and 'onlyIfNew' options are mutually exclusive. Using 'onlyIfMatch' will make the write succeed only if there is an entry for the key with the given content, while 'onlyIfNew' will make the write succeed only if there is no entry for the key.`
      );
    }
    if ("onlyIfMatch" in options && options.onlyIfMatch) {
      if (typeof options.onlyIfMatch !== "string") {
        throw new Error(`The 'onlyIfMatch' property expects a string representing an ETag.`);
      }
      return {
        onlyIfMatch: options.onlyIfMatch
      };
    }
    if ("onlyIfNew" in options && options.onlyIfNew) {
      if (typeof options.onlyIfNew !== "boolean") {
        throw new Error(
          `The 'onlyIfNew' property expects a boolean indicating whether the write should fail if an entry for the key already exists.`
        );
      }
      return {
        onlyIfNew: true
      };
    }
  }
  static validateKey(key) {
    if (key === "") {
      throw new Error("Blob key must not be empty.");
    }
    if (key.startsWith("/") || key.startsWith("%2F")) {
      throw new Error("Blob key must not start with forward slash (/).");
    }
    if (new TextEncoder().encode(key).length > 600) {
      throw new Error(
        "Blob key must be a sequence of Unicode characters whose UTF-8 encoding is at most 600 bytes long."
      );
    }
  }
  static validateDeployID(deployID) {
    if (!/^\w{1,24}$/.test(deployID)) {
      throw new Error(`'${deployID}' is not a valid Netlify deploy ID.`);
    }
  }
  static validateStoreName(name) {
    if (name.includes("/") || name.includes("%2F")) {
      throw new Error("Store name must not contain forward slashes (/).");
    }
    if (new TextEncoder().encode(name).length > 64) {
      throw new Error(
        "Store name must be a sequence of Unicode characters whose UTF-8 encoding is at most 64 bytes long."
      );
    }
  }
  getListIterator(options) {
    const { client, name: storeName } = this;
    const parameters = {};
    if (options?.prefix) {
      parameters.prefix = options.prefix;
    }
    if (options?.directories) {
      parameters.directories = "true";
    }
    return {
      [Symbol.asyncIterator]() {
        let currentCursor = null;
        let done = false;
        return {
          async next() {
            return withSpan(options?.span, "blobs.list.next", async (span) => {
              span?.setAttributes({
                "blobs.store": storeName,
                "blobs.method": "GET",
                "blobs.list.paginate": options?.paginate ?? false,
                "blobs.list.done": done,
                "blobs.list.cursor": currentCursor ?? void 0
              });
              if (done) {
                return { done: true, value: void 0 };
              }
              const nextParameters = { ...parameters };
              if (currentCursor !== null) {
                nextParameters.cursor = currentCursor;
              }
              const res = await client.makeRequest({
                method: "get",
                parameters: nextParameters,
                storeName
              });
              span?.setAttributes({
                "blobs.response.status": res.status
              });
              let blobs = [];
              let directories = [];
              if (![200, 204, 404].includes(res.status)) {
                throw new BlobsInternalError(res);
              }
              if (res.status === 404) {
                done = true;
              } else {
                const page = await res.json();
                if (page.next_cursor) {
                  currentCursor = page.next_cursor;
                } else {
                  done = true;
                }
                blobs = (page.blobs ?? []).map(_Store.formatListResultBlob).filter(Boolean);
                directories = page.directories ?? [];
              }
              return {
                done: false,
                value: {
                  blobs,
                  directories
                }
              };
            });
          }
        };
      }
    };
  }
};
var getStore = (input, options) => {
  if (typeof input === "string") {
    const contextOverride = options?.siteID && options?.token ? { siteID: options?.siteID, token: options?.token } : void 0;
    const clientOptions = getClientOptions(options ?? {}, contextOverride);
    const client = new Client(clientOptions);
    return new Store({ client, name: input });
  }
  if (typeof input?.name === "string") {
    const { name } = input;
    const contextOverride = input?.siteID && input?.token ? { siteID: input?.siteID, token: input?.token } : void 0;
    const clientOptions = getClientOptions(input, contextOverride);
    if (!name) {
      throw new MissingBlobsEnvironmentError(["name"]);
    }
    const client = new Client(clientOptions);
    return new Store({ client, name });
  }
  if (typeof input?.deployID === "string") {
    const clientOptions = getClientOptions(input);
    const { deployID } = input;
    if (!deployID) {
      throw new MissingBlobsEnvironmentError(["deployID"]);
    }
    const client = new Client(clientOptions);
    return new Store({ client, deployID });
  }
  throw new Error(
    "The `getStore` method requires the name of the store as a string or as the `name` property of an options object"
  );
};

// functions-src/deploy/commerce.mjs
var SITE_ORIGIN = "https://firstdeploy.ai";
var PH_HOST = "https://us.i.posthog.com";
var PH_PROJECT_TOKEN = "phc_y9BPZxQLpF7FviUKN6JSBqSUD7fcnwXuXzHzDQ8asLjv";
var DEFAULT_AGENTMAIL_INBOX = "hivesales@agentmail.to";
var cleanPlan = (raw) => {
  const p = String(raw || "").trim().toLowerCase();
  if (p === "keep_it" || p === "keepit" || p === "keep") return "keep_it";
  if (p === "agency") return "agency";
  return null;
};
var isValidKitId = (s) => /^dk_[A-Za-z0-9_-]{4,60}$/.test(String(s || ""));
var isValidAccountId = (s) => /^agency_[A-Za-z0-9_-]{4,80}$/.test(String(s || ""));
var cleanUtm = (s, max = 100) => String(s || "").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, max);
var UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"];
function normalizeUtms(input) {
  const src = input && typeof input === "object" ? input.utm && typeof input.utm === "object" ? input.utm : input : {};
  const out = {};
  for (const k of UTM_KEYS) {
    const v = cleanUtm(src[k]);
    if (v) out[k] = v;
  }
  return out;
}
var EMAIL_RE = /^[^\s@<>"',;]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
var cleanEmail = (s) => {
  const e = String(s || "").trim().slice(0, 254);
  return EMAIL_RE.test(e) ? e : "";
};
var checkoutKey = (sessionId) => `checkout/${sessionId}`;
var orderKey = (sessionId) => `deploy-order/${sessionId}`;
var agencyKey = (accountId) => `agency/${accountId}`;
var subscriptionIndexKey = (subscriptionId) => `subscription/${subscriptionId}`;
function embedSnippetForKit(kitId) {
  return `<script src="${SITE_ORIGIN}/assets/deploy-widget.js" data-deploy-id="${kitId}" async></script>`;
}
async function retrieveCheckoutSession({ sessionId, secretKey, fetchImpl = fetch }) {
  const res = await fetchImpl(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, {
    method: "GET",
    headers: { authorization: `Bearer ${secretKey}` }
  });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, body };
}
function parseDeployCheckoutSession(session) {
  const md = session?.metadata || {};
  const ref = String(session?.client_reference_id || "");
  const plan = cleanPlan(md.plan);
  const kitId = isValidKitId(md.kit_id) ? md.kit_id : isValidKitId(ref) ? ref : "";
  const accountId = isValidAccountId(md.account_id) ? md.account_id : isValidAccountId(ref) ? ref : "";
  return {
    plan,
    kitId,
    accountId,
    customer: session?.customer || null,
    subscription: typeof session?.subscription === "string" ? session.subscription : session?.subscription?.id || null,
    email: cleanEmail(session?.customer_details?.email || session?.customer_email || ""),
    amountTotal: session?.amount_total ?? null,
    currency: session?.currency || null,
    paymentStatus: session?.payment_status || null,
    sessionId: session?.id || "",
    utm: normalizeUtms(md),
    phDistinctId: String(md.ph_distinct_id || "").trim().slice(0, 200)
  };
}
async function capturePostHogEvent({ event, distinctId, properties = {}, fetchImpl = fetch, env = {}, timeoutMs = 2500 }) {
  const apiKey = env.POSTHOG_API_KEY || PH_PROJECT_TOKEN;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${PH_HOST}/batch/`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: ctrl.signal,
      body: JSON.stringify({
        api_key: apiKey,
        batch: [
          {
            event,
            distinct_id: String(distinctId || "anonymous").slice(0, 400),
            properties: { ...properties, $lib: "firstdeploy-server", source: "server" },
            timestamp: (/* @__PURE__ */ new Date()).toISOString()
          }
        ]
      })
    });
    if (!res.ok) throw new Error(`PostHog capture failed (${res.status})`);
    return true;
  } finally {
    clearTimeout(timer);
  }
}
var escHtml = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
function composeDeliveryEmail({ businessName = "", plan, kitId = "", accountId = "", sessionId = "", origin = SITE_ORIGIN }) {
  const name = businessName || "your business";
  const embed = kitId ? embedSnippetForKit(kitId) : "";
  const downloadUrl = kitId ? `${String(origin).replace(/\/$/, "")}/api/deploy/download/${kitId}?session_id=${encodeURIComponent(sessionId)}` : "";
  const successUrl = `${String(origin).replace(/\/$/, "")}/deploy/success?session_id=${encodeURIComponent(sessionId)}`;
  const subject = plan === "agency" ? "Your First Deploy Agency account is active" : `Your AI assistant for ${name} is ready`;
  const lines = [
    `Hi \u2014 thanks for choosing First Deploy.`,
    plan === "agency" ? `Your Agency account (${accountId}) is active: up to 10 white-label client sites, with no First Deploy branding on your clients' sites.` : `Your AI chat assistant for ${name}, built from your website, is now paid and live-ready.`
  ];
  if (kitId) {
    lines.push(``, `Add this snippet to your site (just before </body>):`, ``, embed, ``);
    lines.push(`Download your full kit: ${downloadUrl}`);
    lines.push(`Or open your success page anytime: ${successUrl}`);
  } else {
    lines.push(``, `Generate a client preview at ${String(origin).replace(/\/$/, "")}/deploy/ \u2014 paste the client site URL and you'll get a preview, embed snippet, and kit download for each site.`);
    lines.push(`Your success page: ${successUrl}`);
  }
  lines.push(``, `Questions? Reply to this email.`, ``, `\u2014 First Deploy, Palm Coast, FL`);
  const text = lines.join("\n");
  const html = `<div style="font-family:system-ui,sans-serif;color:#0b1736;line-height:1.6">
<p>Hi \u2014 thanks for choosing First Deploy.</p>
<p>${escHtml(plan === "agency" ? `Your Agency account (${accountId}) is active: up to 10 white-label client sites, with no First Deploy branding on your clients' sites.` : `Your AI chat assistant for ${escHtml(name)}, built from your website, is now paid and live-ready.`)}</p>
${kitId ? `<p>Add this snippet to your site (just before <code>&lt;/body&gt;</code>):</p><pre style="white-space:pre-wrap;background:#0b1736;color:#f8fafc;padding:12px;border-radius:10px">${escHtml(embed)}</pre><p><a href="${escHtml(downloadUrl)}">Download your full kit</a> \xB7 <a href="${escHtml(successUrl)}">Open your success page</a></p>` : `<p>Generate a client preview at <a href="${escHtml(String(origin).replace(/\/$/, "") + "/deploy/")}">${escHtml(String(origin).replace(/\/$/, "") + "/deploy/")}</a> \u2014 paste the client site URL and you'll get a preview, embed snippet, and kit download for each site.</p><p><a href="${escHtml(successUrl)}">Open your success page</a></p>`}
<p>Questions? Reply to this email.</p>
<p>\u2014 First Deploy, Palm Coast, FL</p>
</div>`;
  return { subject, text, html };
}
async function sendDeliveryEmail({ to, businessName, plan, kitId, accountId, sessionId, origin, env = {}, fetchImpl = fetch }) {
  const apiKey = env.AGENTMAIL_API_KEY || "";
  if (!apiKey) return { sent: false, configured: false };
  const inbox = env.AGENTMAIL_INBOX_ID || DEFAULT_AGENTMAIL_INBOX;
  const { subject, text, html } = composeDeliveryEmail({ businessName, plan, kitId, accountId, sessionId, origin });
  const res = await fetchImpl(`https://api.agentmail.to/v0/inboxes/${encodeURIComponent(inbox)}/messages/send`, {
    method: "POST",
    headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
    body: JSON.stringify({ to: [to], subject, text, html })
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`AgentMail send failed (${res.status}): ${detail.slice(0, 160)}`);
  }
  return { sent: true, configured: true };
}
async function storeGet(store, key) {
  try {
    return await store.get(key, { type: "json" }) || null;
  } catch {
    return null;
  }
}
async function unlockKitForSession({ store, session, origin = SITE_ORIGIN, env = {}, fetchImpl = fetch, captureImpl, sendEmailImpl }) {
  const info = parseDeployCheckoutSession(session);
  if (!info.plan || session?.metadata?.source !== "deploy-checkout") return { handled: false };
  const paid = info.paymentStatus === "paid";
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const existingOrder = await storeGet(store, orderKey(info.sessionId));
  if (existingOrder?.status === "done") {
    return { handled: true, alreadyProcessed: true, paid: true, ...info };
  }
  let kit = null;
  if (paid && info.kitId) {
    kit = await storeGet(store, info.kitId);
    if (kit) {
      kit.paid = true;
      kit.plan = info.plan;
      kit.customer = info.customer;
      kit.subscription = info.subscription;
      kit.checkoutSessionId = info.sessionId;
      kit.paidAt = kit.paidAt || nowIso;
      if (info.accountId) kit.accountId = info.accountId;
      await store.setJSON(info.kitId, kit);
    }
  }
  if (paid && info.accountId) {
    const agency = await storeGet(store, agencyKey(info.accountId)) || { id: info.accountId, kitIds: [] };
    agency.status = "active";
    agency.plan = info.plan;
    agency.customer = info.customer;
    agency.subscription = info.subscription;
    agency.email = info.email || agency.email || "";
    agency.paidAt = agency.paidAt || nowIso;
    agency.kitIds = [.../* @__PURE__ */ new Set([...agency.kitIds || [], ...info.kitId ? [info.kitId] : []])];
    await store.setJSON(agencyKey(info.accountId), agency);
  }
  if (paid && info.subscription) {
    await store.setJSON(subscriptionIndexKey(info.subscription), {
      kitId: info.kitId || null,
      accountId: info.accountId || null,
      plan: info.plan,
      customer: info.customer,
      sessionId: info.sessionId
    });
  }
  const order = {
    ...existingOrder || {},
    sessionId: info.sessionId,
    plan: info.plan,
    kitId: info.kitId || null,
    accountId: info.accountId || null,
    customer: info.customer,
    subscription: info.subscription,
    email: info.email || null,
    amountTotal: info.amountTotal,
    currency: info.currency,
    utm: info.utm,
    updatedAt: nowIso
  };
  if (!paid) {
    order.status = "pending_payment";
    await store.setJSON(orderKey(info.sessionId), order).catch(() => {
    });
    await store.setJSON(checkoutKey(info.sessionId), { ...order, status: "pending_payment" }).catch(() => {
    });
    return { handled: true, alreadyProcessed: false, paid: false, ...info };
  }
  order.status = "unlocked";
  if (!order.posthogSent) {
    const capture = captureImpl || ((args) => capturePostHogEvent({ ...args, fetchImpl, env }));
    try {
      await capture({
        event: "paid",
        distinctId: info.phDistinctId || info.customer || info.kitId || info.accountId || info.sessionId,
        properties: {
          page: "/deploy/",
          plan: info.plan,
          kit_id: info.kitId || "",
          account_id: info.accountId || "",
          customer: info.customer || "",
          subscription: info.subscription || "",
          session_id: info.sessionId,
          amount_total: info.amountTotal,
          currency: info.currency,
          business_name: kit?.profile?.name || "",
          ...info.utm
        }
      });
      order.posthogSent = true;
    } catch (e) {
      console.error("deploy-webhook: PostHog paid capture failed:", String(e?.message || e).slice(0, 160));
    }
  }
  await store.setJSON(orderKey(info.sessionId), order).catch(() => {
  });
  let emailSent = !!order.emailSent;
  let emailConfigured = !!(env.AGENTMAIL_API_KEY || sendEmailImpl);
  if (!order.emailSent && info.email) {
    const send = sendEmailImpl || ((args) => sendDeliveryEmail({ ...args, fetchImpl, env }));
    try {
      const r = await send({
        to: info.email,
        businessName: kit?.profile?.name || "",
        plan: info.plan,
        kitId: info.kitId,
        accountId: info.accountId,
        sessionId: info.sessionId,
        origin
      });
      emailSent = !!r?.sent;
      emailConfigured = r?.configured !== false;
      if (emailSent) order.emailSent = true;
    } catch (e) {
      order.emailError = String(e?.message || e).slice(0, 200);
      await store.setJSON(orderKey(info.sessionId), order).catch(() => {
      });
      throw e;
    }
  }
  order.status = "done";
  order.emailConfigured = emailConfigured;
  await store.setJSON(orderKey(info.sessionId), order);
  await store.setJSON(checkoutKey(info.sessionId), { ...order, status: "paid" }).catch(() => {
  });
  return { handled: true, alreadyProcessed: false, paid: true, emailSent, ...info };
}
function buildSuccessPayload({ session, kit = null, origin = SITE_ORIGIN }) {
  if (!session || session.metadata?.source !== "deploy-checkout")
    return { ok: false, httpStatus: 404, error: "We couldn't find that checkout session.", code: "session_not_found" };
  const info = parseDeployCheckoutSession(session);
  if (info.paymentStatus !== "paid")
    return { ok: true, paid: false, status: info.paymentStatus || "unpaid", plan: info.plan, kitId: info.kitId || null, accountId: info.accountId || null };
  const base = String(origin || SITE_ORIGIN).replace(/\/$/, "");
  return {
    ok: true,
    paid: true,
    plan: info.plan,
    kitId: info.kitId || null,
    accountId: info.accountId || null,
    businessName: kit?.profile?.name || "",
    embedSnippet: info.kitId ? embedSnippetForKit(info.kitId) : null,
    downloadUrl: info.kitId ? `${base}/api/deploy/download/${info.kitId}?session_id=${encodeURIComponent(info.sessionId)}` : null,
    previewUrl: info.kitId ? `${base}/deploy/preview/${info.kitId}` : null,
    customer: info.customer,
    subscription: info.subscription
  };
}

// functions-src/deploy-checkout-status.mjs
var JSON_H = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store, max-age=0", "x-robots-tag": "noindex, nofollow" };
var deploy_checkout_status_default = async (req) => {
  try {
    const sessionId = String(new URL(req.url).searchParams.get("session_id") || "");
    if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId))
      return new Response(JSON.stringify({ ok: false, error: "Missing checkout session.", code: "bad_session" }), { status: 400, headers: JSON_H });
    const env = process.env;
    const secretKey = env.STRIPE_SECRET_KEY || "";
    if (!secretKey) {
      console.error("deploy-checkout-status: STRIPE_SECRET_KEY is not configured");
      return new Response(JSON.stringify({ ok: false, error: "Checkout status is unavailable.", code: "checkout_unavailable" }), { status: 500, headers: JSON_H });
    }
    const { ok, status, body: session } = await retrieveCheckoutSession({ sessionId, secretKey });
    if (!ok) {
      console.error(`deploy-checkout-status: Stripe retrieve failed (${status}) code=${session?.error?.code || "unknown"}`);
      return new Response(JSON.stringify({ ok: false, error: "We couldn't find that checkout session.", code: "session_not_found" }), { status: 404, headers: JSON_H });
    }
    if (session?.metadata?.source !== "deploy-checkout")
      return new Response(JSON.stringify({ ok: false, error: "We couldn't find that checkout session.", code: "session_not_found" }), { status: 404, headers: JSON_H });
    const kits = getStore({ name: "deploy-kits", consistency: "strong" });
    const info = parseDeployCheckoutSession(session);
    const origin = new URL(req.url).origin;
    let kit = info.kitId ? await kits.get(info.kitId, { type: "json" }).catch(() => null) : null;
    if (info.paymentStatus === "paid") {
      try {
        await unlockKitForSession({ store: kits, session, origin, env });
        if (info.kitId) kit = await kits.get(info.kitId, { type: "json" }).catch(() => null) || kit;
      } catch (e) {
        console.error("deploy-checkout-status: reconcile unlock failed:", String(e?.message || e).slice(0, 160));
      }
    }
    const payload = buildSuccessPayload({ session, kit, origin });
    return new Response(JSON.stringify(payload), { status: payload.ok ? 200 : 404, headers: JSON_H });
  } catch (e) {
    console.error("deploy-checkout-status:", String(e?.message || e).slice(0, 200));
    return new Response(JSON.stringify({ ok: false, error: "Status unavailable right now.", code: "internal" }), { status: 500, headers: JSON_H });
  }
};
var config = { path: "/api/deploy/checkout-status", method: ["GET"] };
export {
  config,
  deploy_checkout_status_default as default
};

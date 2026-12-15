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

// netlify/lib/links.mjs
var LINKS = {
  // consult.html ledger
  "consult-30": "https://buy.stripe.com/fZufZh92Qf9p5eB2XU2ZO1h",
  // AI Consult — 30 minutes, $75
  "consult-60": "https://buy.stripe.com/eVq9ATbaY6CT6iF7ea2ZO1g",
  // AI Consult — 1 hour, $150
  "consult-pack": "https://buy.stripe.com/7sY9ATenabXd7mJ7ea2ZO1i",
  // AI Consult — 10-hour pack deposit, $625
  // 2026-10-20 reprice: $500 setup ($250 deposit + $250 at go-live), then $100/mo.
  // Old $1,750 plink_1ULRcl... and $875 plink_1ULPTD... left active, no longer linked.
  "start": "https://buy.stripe.com/cNi7sL92QbXdbCZ5622ZO1H",
  // $500 pay in full, plink_1USjWVFJWYd4pYuxz27Eg2Vc
  "deposit": "https://buy.stripe.com/4gMaEX4MA1izdL77ea2ZO1G",
  // 2026-11-01 founding: $250 setup + $100/mo, plink_1UX0nfFJWYd4pYuxUyMst3Ph
  "founding": "https://buy.stripe.com/aFaaEXgvie5lePbaqm2ZO1K",
  // $250 deposit, plink_1USjWQFJWYd4pYuxG85Ssduj
  "monthly": "https://buy.stripe.com/00wdR91Ao1izdL70PM2ZO1I",
  // $100/mo, plink_1USjWXFJWYd4pYux4S2JPqcg
  // 2026-11-24: gate leftover raw checkout CTAs through /go
  "freight2500": "https://buy.stripe.com/5kQaEX1Ao4uL22p9mi2ZO1U",
  // Freight Ops AI agent proof, $2,500, plink_1UdHNBFJWYd4pYuxM4PVXhPX
  "first-workflow": "https://buy.stripe.com/9B66oH2Es4uL6iF5622ZO1C",
  // First Workflow, $97, plink_1UPM1bFJWYd4pYuxVczkIlXW
  // 2026-11-24 B2B reset: new price ladder.
  "sprint": "https://buy.stripe.com/6oU14n2Es6CTfTf7ea2ZO1V",
  // Agent Audit & Stabilization Sprint, $2,500 one time, plink_1UfPTRFJWYd4pYuxa5KapeUp
  "retainer": "https://buy.stripe.com/eVq5kD3Iw4uLePbfKG2ZO1W"
  // Fractional AI Ops Retainer, $3,500/mo, plink_1UfPTSFJWYd4pYuxGXdMUAT3
};
var ALIASES = {
  "setup": "start"
};

// netlify/lib/deposit.mjs
var DEFAULT_DEPOSIT_CENTS = 25e3;
var PRODUCT_NAME = "First Deploy booking deposit";
var SUCCESS_URL = "https://firstdeploy.ai/thanks?session_id={CHECKOUT_SESSION_ID}";
var CANCEL_URL = "https://book.firstdeploy.ai/";
var ERROR_PATH = "/deposit/error/";
var TTL_SECONDS = 24 * 60 * 60 - 60;
var cleanRef = (s) => String(s || "").replace(/[^A-Za-z0-9_-]/g, "_").replace(/_+/g, "_").replace(/^_|_$/g, "").slice(0, 64);
function depositCents(env) {
  const n = parseInt(env, 10);
  return Number.isInteger(n) && n >= 100 && n <= 1e6 ? n : DEFAULT_DEPOSIT_CENTS;
}
var EMAIL_RE = /^[^\s@<>"',;]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
var cleanEmail = (s) => {
  const e = String(s || "").trim().slice(0, 254);
  return EMAIL_RE.test(e) ? e : "";
};
function buildSessionParams({ cents, nowSec, ref, bookingRef, from, src, email, promoConsent = true }) {
  const p = [
    ["mode", "payment"],
    ["currency", "usd"],
    ["line_items[0][quantity]", "1"],
    ["line_items[0][price_data][currency]", "usd"],
    ["line_items[0][price_data][unit_amount]", String(cents)],
    ["line_items[0][price_data][product_data][name]", PRODUCT_NAME],
    ["adaptive_pricing[enabled]", "false"],
    ["after_expiration[recovery][enabled]", "true"],
    ["after_expiration[recovery][allow_promotion_codes]", "false"],
    ["customer_creation", "always"],
    ["expires_at", String(nowSec + TTL_SECONDS)],
    ["success_url", SUCCESS_URL],
    ["cancel_url", CANCEL_URL],
    ["metadata[source]", "go-deposit"],
    ["metadata[site]", "firstdeploy.ai"],
    ["metadata[offer]", "deposit"],
    ["payment_intent_data[metadata][source]", "go-deposit"]
  ];
  if (email) p.push(["customer_email", email]);
  if (ref) p.push(["client_reference_id", ref.slice(0, 200)]);
  if (bookingRef) p.push(["metadata[booking_ref]", bookingRef]);
  if (from) p.push(["metadata[from]", from.slice(0, 60)]);
  if (src) p.push(["metadata[src]", src.slice(0, 24)]);
  if (promoConsent) p.push(["consent_collection[promotions]", "auto"]);
  return p;
}
var encode = (pairs) => pairs.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
async function postSession(key, pairs, idem, fetchImpl) {
  const r = await fetchImpl("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      authorization: `Bearer ${key}`,
      "content-type": "application/x-www-form-urlencoded",
      "idempotency-key": idem,
      "stripe-version": "2025-09-30.clover"
    },
    body: encode(pairs)
  });
  let body = {};
  try {
    body = await r.json();
  } catch {
  }
  return { ok: r.ok, status: r.status, body };
}
async function createDepositSession(opts, { key, fetchImpl = fetch, idem }) {
  let res = await postSession(key, buildSessionParams({ ...opts, promoConsent: true }), idem, fetchImpl);
  let consent = true;
  if (!res.ok && /consent|promotion|terms/i.test(JSON.stringify(res.body?.error || {}))) {
    console.warn("go-deposit: consent_collection refused, retrying without it:", res.body?.error?.code || res.status);
    res = await postSession(key, buildSessionParams({ ...opts, promoConsent: false }), idem + "-nc", fetchImpl);
    consent = false;
  }
  return { ...res, consent };
}

// netlify/functions/go.mjs
var BOT_RE = /bot|crawl|spider|slurp|preview|facebookexternalhit|embedly|quora link|whatsapp|telegram|discord|skype|curl|wget|python|httpx|aiohttp|go-http|java\/|okhttp|axios|node-fetch|undici|headless|phantom|puppeteer|playwright|lighthouse|pagespeed|monitor|uptime|scan|check|validator|feed|fetch|archiver|semrush|ahrefs|mj12|dotbot|petalbot|bytespider|gptbot|claude|perplexity|chatgpt|oai-search|google-extended|bingpreview/i;
var TEST_RE = /fd-clicktest|ah-clicktest/i;
var clean = (s, max = 40) => String(s || "").toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, max);
function fromPage(url, referer) {
  const q = clean(url.searchParams.get("from"));
  if (q) return q;
  try {
    const r = new URL(referer);
    if (/(^|\.)firstdeploy\.ai$/i.test(r.hostname) || /netlify\.app$/i.test(r.hostname)) {
      const p = clean(r.pathname.replace(/\.html$/, "").replace(/^\/+|\/+$/g, "").replace(/\//g, "-"));
      return p || "home";
    }
    return clean("ext-" + r.hostname);
  } catch {
    return "direct";
  }
}
// 2026-11-27 traffic fixes: tracked /go/triage, X/email arrivals skip the confirm page on /go/sprint,
// server hits go to PostHog as go_click only (buy_click fires on the confirm click in the page),
// and our own traffic (box WARP egress, QA user agents) is never sent.
var TRIAGE_URL = "https://calendar.google.com/calendar/appointments/schedules/AcZssZ08PSsZYPUrigPxN1Ax27CJh01QY8fjWo1mGYVhlX5vh0QUTqBzXF4NSNwDyLw487B8fNegD8JV";
var PH_KEY = "phc_y9BPZxQLpF7FviUKN6JSBqSUD7fcnwXuXzHzDQ8asLjv";
var PH_HOST = "https://us.i.posthog.com";
// 2026-12-01: known scanner / internal UAs and the default Playwright iPhone UA are never sent to PostHog.
var INTERNAL_UA_RE = /shipcheck|headlesschrome|fd-clicktest|ah-clicktest|curl\/|owner-security-review|agenthivesalesread|respondent-domainsecurity|iphone os 13_2_3/i;
var DIRECT_SKIP = /* @__PURE__ */ new Set(["sprint"]);
var DIRECT_UTM = /* @__PURE__ */ new Set(["x", "twitter", "email", "e-mail", "newsletter"]);
var DIRECT_REF_RE = /(^|\.)(t\.co|x\.com|twitter\.com|mail\.google\.com|outlook\.live\.com|outlook\.office\.com|outlook\.office365\.com|mail\.yahoo\.com|mail\.aol\.com|mail\.proton\.me|mail\.zoho\.com|fastmail\.com|mail\.superhuman\.com|icloud\.com)$/i;
function clientIp(req, context) {
  const f = (req.headers.get("x-nf-client-connection-ip") || req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  return (f || context?.ip || "").slice(0, 80) || null;
}
function isInternalIp(ip) {
  const a = String(ip || "").toLowerCase();
  return a.startsWith("104.28.") || a.startsWith("2a09:bac");
}
function isInternal(ip, ua) {
  return isInternalIp(ip) || INTERNAL_UA_RE.test(ua || "");
}
function isDirectFromXOrEmail(url, referer) {
  const utm = (url.searchParams.get("utm_source") || "").trim().toLowerCase();
  if (DIRECT_UTM.has(utm)) return true;
  if (!referer) return false;
  try {
    return DIRECT_REF_RE.test(new URL(referer).hostname.replace(/\.$/, ""));
  } catch {
    return false;
  }
}
// 2026-12-01 identity stitch: at click time ph.js sets a 2-minute first-party cookie ph_stitch=<distinct_id>|<session_id>[|<click_id>]
// (Path=/go), so server-side clicks join the page's $pageview session. Ids are never put in the redirect URL.
// 2026-12-02: the optional third part is the click id the browser also put on its client-side go_click / triage_click.
// 2026-12-15: ph.js also appends ph_did/ph_sid to the /go URL at click time. When ph_did is present the server
// capture is tagged via=client_stitched with that distinct_id/$session_id; the ids are still never forwarded
// into the redirect destination (dest is built only from LINKS + client_reference_id/UTMs below).
var ID_RE = /^[A-Za-z0-9_$.:@+-]{6,200}$/;
var CLICK_ID_RE = /^[A-Za-z0-9_-]{6,40}$/;
function clientIds(req) {
  try {
    const m = (req.headers.get("cookie") || "").match(/(?:^|;\s*)ph_stitch=([^;]+)/);
    if (!m) {
      // fallback: PostHog's own first-party cookie carries $sesid = [lastActivity, sessionId, start]
      const pm = (req.headers.get("cookie") || "").match(new RegExp("(?:^|;\\s*)ph_" + PH_KEY + "_posthog=([^;]+)"));
      const ps = pm ? JSON.parse(decodeURIComponent(pm[1]))?.$sesid : null;
      const psid = Array.isArray(ps) ? String(ps[1] || "") : "";
      return { did: null, sid: ID_RE.test(psid) ? psid : null, cid: null };
    }
    const [did = "", sid = "", cid = ""] = decodeURIComponent(m[1]).split("|").map((x) => x.trim());
    return { did: ID_RE.test(did) ? did : null, sid: ID_RE.test(sid) ? sid : null, cid: CLICK_ID_RE.test(cid) ? cid : null };
  } catch {
    return { did: null, sid: null, cid: null };
  }
}
function phCookieDid(req) {
  const m = (req.headers.get("cookie") || "").match(new RegExp("(?:^|;\\s*)ph_" + PH_KEY + "_posthog=([^;]+)"));
  if (m) {
    try {
      const id = String(JSON.parse(decodeURIComponent(m[1]))?.distinct_id || "").trim();
      if (id) return id.slice(0, 200);
    } catch {
    }
  }
  return null;
}
function phDistinctId(req) {
  const cid = clientIds(req).did;
  if (cid) return cid;
  return phCookieDid(req) || "anon_" + (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2));
}
function clientParamIds(url) {
  const did = url.searchParams.get("ph_did") || "";
  const sid = url.searchParams.get("ph_sid") || "";
  return { did: ID_RE.test(did) ? did : null, sid: ID_RE.test(sid) ? sid : null };
}
function hasAnyDistinctId(req, url) {
  return !!(clientParamIds(url).did || clientIds(req).did || phCookieDid(req));
}
// 2026-12-15 scanner filter: no browser distinct_id behind the hit, and either a scanner user agent or
// 3+ different /go slugs from one IP within 30s. Velocity state is a best-effort in-memory map with a
// 30s TTL: it only covers warm isolates of this function, so a scanner spread across cold starts or
// concurrent instances can slip under the slug-velocity rule (the UA rule still applies everywhere).
var SCANNER_UA_RE = /Lightpanda|HeadlessChrome|python-requests|curl|Go-http|node-fetch/i;
var VELOCITY_WINDOW_MS = 30 * 1000;
var goVelocityByIp = new Map();
function recordGoVelocity(ip, slug, nowMs) {
  if (!ip) return 0;
  const cutoff = nowMs - VELOCITY_WINDOW_MS;
  const hits = (goVelocityByIp.get(ip) || []).filter((h) => h.ts >= cutoff);
  hits.push({ slug, ts: nowMs });
  goVelocityByIp.set(ip, hits);
  if (goVelocityByIp.size > 10000) {
    for (const [k, v] of goVelocityByIp) {
      if (!v.some((h) => h.ts >= cutoff)) goVelocityByIp.delete(k);
      if (goVelocityByIp.size <= 10000) break;
    }
  }
  return new Set(hits.map((h) => h.slug)).size;
}
function goScannerReason(req, context, url, slug) {
  const ua = req.headers.get("user-agent") || "";
  if (req.method !== "GET" || TEST_RE.test(ua)) return null;
  if (hasAnyDistinctId(req, url)) return null;
  const distinctSlugs = recordGoVelocity(clientIp(req, context), slug, Date.now());
  if (SCANNER_UA_RE.test(ua)) return "scanner_ua";
  if (distinctSlugs >= 3) return "slug_velocity";
  return null;
}
function phCaptureScanner(req, context, slug, reason) {
  const ua = req.headers.get("user-agent") || "";
  const ip = clientIp(req, context);
  // Our own egress ranges are still never sent; the UA-based internal suppression is not reused here
  // because a scanner UA (curl etc.) is exactly the signal this event exists to record.
  if (isInternalIp(ip)) return;
  const id = "anon_" + (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2));
  const url = new URL(req.url);
  const properties = {
    slug,
    ua: ua.slice(0, 400),
    reason,
    bot: true,
    via: "server_go",
    source: "server",
    site: "firstdeploy.ai",
    project: "598301",
    country: context.geo?.country?.code || null,
    $lib: "firstdeploy-go",
    $lib_version: "2026-12-02",
    $current_url: url.toString().slice(0, 1000),
    $host: url.host,
    $pathname: url.pathname,
    $referrer: (req.headers.get("referer") || "").slice(0, 500),
    $raw_user_agent: ua.slice(0, 400),
    $ip: ip,
    $process_person_profile: true
  };
  const ts = (/* @__PURE__ */ new Date()).toISOString();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2500);
  const send = fetch(PH_HOST + "/batch/", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ api_key: PH_KEY, batch: [{ event: "go_scanner_hit", distinct_id: id, properties, timestamp: ts }] }),
    signal: ctrl.signal
  }).catch((e) => console.error("go: posthog capture failed", String(e && e.message || e).slice(0, 200))).finally(() => clearTimeout(timer));
  if (context.waitUntil) context.waitUntil(send);
}
function phCapture(req, context, events, props) {
  const ua = req.headers.get("user-agent") || "";
  const ip = clientIp(req, context);
  if (isInternal(ip, ua)) return;
  const url = new URL(req.url);
  const pids = clientParamIds(url);
  const id = pids.did || phDistinctId(req);
  const referer = req.headers.get("referer") || "";
  const properties = {
    ...props,
    distinct_id: id,
    via: "server_go",
    // 2026-12-02: server /go capture is tagged source=server; the browser capture in ph.js is source=client.
    source: "server",
    site: "firstdeploy.ai",
    project: "598301",
    country: context.geo?.country?.code || null,
    $lib: "firstdeploy-go",
    $lib_version: "2026-12-02",
    $current_url: url.toString().slice(0, 1000),
    $host: url.host,
    $pathname: url.pathname,
    $referrer: referer.slice(0, 500),
    $raw_user_agent: ua.slice(0, 400),
    $ip: ip,
    $process_person_profile: true
  };
  const cids = clientIds(req);
  if (cids.sid) properties.$session_id = cids.sid;
  // 2026-12-15: ph_did/ph_sid appended by ph.js at click time win over the cookie ids and tag the capture client_stitched.
  if (pids.did) {
    properties.via = "client_stitched";
    if (pids.sid) properties.$session_id = pids.sid;
  }
  properties.id_stitched = !!(cids.did || pids.did);
  // 2026-12-07: go_click / triage_click with no ph_stitch cookie (no browser session behind it) are tagged bot=true. Redirects unchanged; buy_click is not tagged.
  if (!events.includes("buy_click")) properties.bot = !(cids.did || pids.did);
  properties.client_click_id = cids.cid || null;
  properties.id_source = pids.did ? "ph_did_param" : cids.did ? "stitch" : new RegExp("(?:^|;\\s*)ph_" + PH_KEY + "_posthog=").test(req.headers.get("cookie") || "") ? "ph_cookie" : "anon";
  for (const [k, v] of url.searchParams.entries()) if (/^utm_[a-z0-9_]+$/i.test(k) && v && properties[k.toLowerCase()] === void 0) properties[k.toLowerCase()] = v.slice(0, 200);
  const ts = (/* @__PURE__ */ new Date()).toISOString();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2500);
  const send = fetch(PH_HOST + "/batch/", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ api_key: PH_KEY, batch: events.map((event) => ({ event, distinct_id: id, properties, timestamp: ts })) }),
    signal: ctrl.signal
  }).catch((e) => console.error("go: posthog capture failed", String(e && e.message || e).slice(0, 200))).finally(() => clearTimeout(timer));
  if (context.waitUntil) context.waitUntil(send);
}
var go_default = async (req, context) => {
  const url = new URL(req.url);
  const asked = clean(context.params?.name || url.pathname.split("/").pop(), 60);
  const name = ALIASES[asked] || asked;
  if (name === "triage") {
    const tRef = req.headers.get("referer") || "";
    const tUa = req.headers.get("user-agent") || "";
    const tBot = !TEST_RE.test(tUa) && (!tUa || BOT_RE.test(tUa));
    const tPrefetch = /prefetch|prerender/i.test((req.headers.get("sec-purpose") || "") + (req.headers.get("purpose") || "") + (req.headers.get("x-moz") || ""));
    if (req.method === "GET" && !tPrefetch && !TEST_RE.test(tUa)) {
      const tScanner = goScannerReason(req, context, url, "triage");
      if (tScanner) {
        phCaptureScanner(req, context, "triage", tScanner);
      } else if (!tBot) {
        phCapture(req, context, ["go_click", "triage_click"], { slug: "triage", product: "triage", cta: "triage", from: fromPage(url, tRef), gate: "triage", destination: TRIAGE_URL, destination_host: "calendar.google.com" });
      }
    }
    // 2026-12-15: strip ph_did/ph_sid from the outgoing Location (defensive: today TRIAGE_URL carries no
    // query params and request params are never forwarded, so the destination is unchanged; every other
    // param in TRIAGE_URL is kept, and status/captured events are exactly as before).
    const tLoc = new URL(TRIAGE_URL);
    tLoc.searchParams.delete("ph_did");
    tLoc.searchParams.delete("ph_sid");
    return new Response(null, { status: 302, headers: { "cache-control": "no-store, max-age=0", "x-robots-tag": "noindex, nofollow", location: tLoc.toString() } });
  }
  const target = LINKS[name];
  if (!target) {
    return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  }
  const referer = req.headers.get("referer") || "";
  const ua = req.headers.get("user-agent") || "";
  const from = fromPage(url, referer);
  const test = TEST_RE.test(ua);
  const bot = !test && (!ua || BOT_RE.test(ua));
  const kind = test ? "test" : bot ? "bot" : "human";
  const dest = new URL(target);
  const src = clean(url.searchParams.get("src"), 24);
  const ref = `fd_${src ? src + "_" : ""}${from}_${name}`.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 200);
  dest.searchParams.set("client_reference_id", ref);
  dest.searchParams.set("utm_source", "firstdeploy.ai");
  dest.searchParams.set("utm_medium", "site");
  dest.searchParams.set("utm_campaign", name);
  dest.searchParams.set("utm_content", from);
  if (src) dest.searchParams.set("utm_term", src);
  const prefetch = /prefetch|prerender/i.test(
    (req.headers.get("sec-purpose") || "") + (req.headers.get("purpose") || "") + (req.headers.get("x-moz") || "")
  );
  if (req.method === "GET" && !prefetch) {
    const now = /* @__PURE__ */ new Date();
    const ts = now.toISOString();
    const rand = Math.random().toString(36).slice(2, 8);
    const key = `ev/${name}/${ts.slice(0, 10)}/${ts}_${kind}_${from}_${rand}`;
    const event = {
      name,
      from,
      src: src || null,
      referer: referer.slice(0, 500),
      ts,
      ua: ua.slice(0, 400),
      bot,
      test,
      country: context.geo?.country?.code || null,
      target
    };
    try {
      const store = getStore({ name: "go-clicks", consistency: "strong" });
      const write = store.setJSON(key, event);
      if (context.waitUntil) context.waitUntil(write.catch((e) => console.error("go: blob write failed", e)));
      else await write;
    } catch (e) {
      console.error("go: blob write failed", e);
    }
  }
  if (name === "deposit") {
    const noStore = { "cache-control": "no-store, max-age=0", "x-robots-tag": "noindex, nofollow" };
    if (req.method === "HEAD" || prefetch) {
      return new Response(null, { status: 204, headers: noStore });
    }
    if (req.method === "GET") {
      if (bot) {
        return new Response("Checkout links open for people, not bots.", { status: 403, headers: { ...noStore, "content-type": "text/plain; charset=utf-8" } });
      }
      return new Response(confirmPage(url), {
        status: 200,
        headers: { ...noStore, "content-type": "text/html; charset=utf-8" }
      });
    }
    const origin = req.headers.get("origin") || "";
    const site = req.headers.get("sec-fetch-site") || "";
    const sameOrigin = /^https:\/\/(www\.)?firstdeploy\.ai$/i.test(origin) || /\.netlify\.app$/i.test(origin) || site === "same-origin";
    if (req.method !== "POST" || bot || !sameOrigin) {
      return new Response(null, { status: 303, headers: { ...noStore, location: url.pathname + url.search } });
    }
    let form = null;
    try {
      form = await req.formData();
    } catch {
    }
    const rawEmail = form ? String(form.get("email") || "") : "";
    const honey = form ? String(form.get("company_website") || "") : "";
    if (honey) {
      return new Response(null, { status: 303, headers: { ...noStore, location: url.pathname + url.search } });
    }
    const email = cleanEmail(rawEmail);
    if (!email) {
      return new Response(confirmPage(url, { error: rawEmail ? "That email doesn't look right. Please check it." : "Please enter your email so we can reach you about setup.", email: rawEmail }), {
        status: 422,
        headers: { ...noStore, "content-type": "text/html; charset=utf-8" }
      });
    }
    try {
      const ts = (/* @__PURE__ */ new Date()).toISOString();
      const lead = { email, from, src: src || null, ref: ref || null, ts, test, country: context.geo?.country?.code || null };
      const store = getStore({ name: "deposit-leads", consistency: "strong" });
      const write = store.setJSON(`leads/${ts.slice(0, 10)}/${ts}_${Math.random().toString(36).slice(2, 8)}`, lead);
      if (context.waitUntil) context.waitUntil(write.catch((e) => console.error("go-deposit: lead write failed", e)));
      else await write;
    } catch (e) {
      console.error("go-deposit: lead write failed", e);
    }
    const key = process.env.STRIPE_SECRET_KEY;
    try {
      if (!key) throw new Error("missing STRIPE_SECRET_KEY");
      const res = await createDepositSession(
        {
          cents: depositCents(process.env.DEPOSIT_CENTS),
          nowSec: Math.floor(Date.now() / 1e3),
          ref,
          bookingRef: cleanRef(url.searchParams.get("ref")),
          from,
          src,
          email
        },
        { key, idem: `go-deposit-${crypto.randomUUID()}` }
      );
      if (!res.ok || !res.body?.url) throw new Error(`stripe ${res.status} ${res.body?.error?.code || res.body?.error?.type || ""}`);
      console.log("go-deposit: session", res.body.id, "consent", res.consent);
      return new Response(null, { status: 303, headers: { ...noStore, location: res.body.url } });
    } catch (e) {
      console.error("go-deposit: checkout failed", String(e && e.message || e).slice(0, 200));
      return new Response(null, { status: 303, headers: { ...noStore, location: ERROR_PATH } });
    }
  }
  // 2026-11-02: every Payment Link is POST-only. Crawlers, link previews, prefetchers and HEAD
  // requests never get a Stripe URL, so they cannot open Checkout sessions.
  const hdrs = { "cache-control": "no-store, max-age=0", "x-robots-tag": "noindex, nofollow" };
  // 2026-12-15: scanner classification only swaps which event is captured below; every response
  // (204 prefetch, 403 bot, interstitial 200, direct 302, POST 303) stays exactly as before.
  const scannerReason = prefetch ? null : goScannerReason(req, context, url, name);
  if (req.method === "HEAD" || prefetch) {
    return new Response(null, { status: 204, headers: hdrs });
  }
  if (bot) {
    if (scannerReason) phCaptureScanner(req, context, name, scannerReason);
    return new Response("Checkout links open for people, not bots.", { status: 403, headers: { ...hdrs, "content-type": "text/plain; charset=utf-8" } });
  }
  if (req.method === "GET") {
    const cref = dest.searchParams.get("client_reference_id");
    const evProps = { slug: name, product: name, from, src: src || null, kind, client_reference_id: cref, destination_host: dest.host, href: dest.origin + dest.pathname };
    if (DIRECT_SKIP.has(name) && isDirectFromXOrEmail(url, referer)) {
      if (scannerReason) phCaptureScanner(req, context, name, scannerReason);
      else if (!test) phCapture(req, context, ["go_click"], { ...evProps, gate: "direct" });
      return new Response(null, { status: 302, headers: { ...hdrs, "referrer-policy": "no-referrer-when-downgrade", location: dest.toString() } });
    }
    if (scannerReason) phCaptureScanner(req, context, name, scannerReason);
    else if (!test) phCapture(req, context, ["go_click"], { ...evProps, gate: "interstitial" });
    return new Response(linkConfirmPage(url, name), { status: 200, headers: { ...hdrs, "content-type": "text/html; charset=utf-8" } });
  }
  const lOrigin = req.headers.get("origin") || "";
  const lSite = req.headers.get("sec-fetch-site") || "";
  const lSame = /^https:\/\/(www\.)?firstdeploy\.ai$/i.test(lOrigin) || /\.netlify\.app$/i.test(lOrigin) || lSite === "same-origin";
  let lForm = null;
  try {
    lForm = await req.formData();
  } catch {
  }
  const lHoney = lForm ? String(lForm.get("company_website") || "") : "";
  if (req.method !== "POST" || !lSame || lHoney) {
    return new Response(null, { status: 303, headers: { ...hdrs, location: url.pathname + url.search } });
  }
  return new Response(null, { status: 303, headers: { ...hdrs, location: dest.toString() } });
};
var LINK_LABELS = {
  "consult-30": ["AI Consult: 30 minutes", "$75"],
  "consult-60": ["AI Consult: 1 hour", "$150"],
  "consult-pack": ["AI Consult: 10-hour pack", "$625 up front"],
  "start": ["First Deploy setup", "$500"],
  "founding": ["First Deploy founding setup", "$250 setup, then $100/mo"],
  "monthly": ["First Deploy monthly desk", "$100/mo"],
  "freight2500": ["Freight Ops AI agent proof", "$2,500"],
  "first-workflow": ["First Workflow", "$97"],
  "sprint": ["Agent Audit & Stabilization Sprint", "$2,500 fixed price, 5 business days"],
  "retainer": ["Fractional AI Ops Retainer", "$3,500/mo"]
};
// Keep ph_did/ph_sid out of the confirm form's POST URL; the server already received them on the GET
// that rendered this page, and the POST handler captures nothing. Same-site fallback redirects keep them.
function goActionUrl(url) {
  const u = new URL(url.toString());
  u.searchParams.delete("ph_did");
  u.searchParams.delete("ph_sid");
  return u.pathname + u.search;
}
function linkConfirmPage(url, name) {
  const [label, price] = LINK_LABELS[name] || ["First Deploy checkout", ""];
  const action = esc(goActionUrl(url));
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${esc(label)} | First Deploy</title>
<style>body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#020617;color:#f8fafc;margin:0;display:flex;min-height:100vh;align-items:center;justify-content:center}
main{background:#0b1736;border:1px solid #1e3a5f;max-width:420px;margin:24px;padding:32px;border-radius:14px;text-align:center}
h1{font-size:1.4rem;margin:0 0 6px}.p{color:#67e8f9;font-weight:700;margin:0 0 14px}p{color:#cbd5e1;line-height:1.5}
button{font:inherit;font-weight:700;background:#67e8f9;color:#020617;border:0;border-radius:10px;padding:14px 22px;width:100%;cursor:pointer;margin-top:8px}
.hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}a{color:#cbd5e1;font-size:.9rem}</style></head><body><main>
<h1>${esc(label)}</h1>${price ? `<p class="p">${esc(price)}</p>` : ""}
<p>Secure checkout by Stripe opens on the next step.</p>
<form method="post" action="${action}">
<div class="hp" aria-hidden="true"><label for="company_website">Leave blank</label><input id="company_website" name="company_website" type="text" tabindex="-1" autocomplete="off"></div>
<button type="submit">Continue to secure checkout</button></form>
<p>Questions first? Call <a href="tel:+13203356186">(320) 335-6186</a>.</p>
<p><a href="/" rel="nofollow">Back to firstdeploy.ai</a></p>
</main></body>
<script src="/assets/ph.js" defer data-posthog-project="598301"></script>
<script>
document.addEventListener("submit",function(e){try{var f=e.target;if(!f||!f.tagName||f.tagName.toLowerCase()!=="form")return;var sku=(location.pathname.replace(/[/]+$/,"").split("/")||[]).pop();var fire=function(){if(window.posthog&&typeof posthog.capture==="function"){posthog.capture("buy_click",{sku:sku,product:sku,via:"go_confirm",site:location.hostname,$pathname:location.pathname,$host:location.host},{send_instantly:true,transport:"sendBeacon"});}};if(window.posthog)fire();else setTimeout(fire,50);}catch(err){}},true);
</script>
</html>`;
}
var esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
function confirmPage(url, { error = "", email = "" } = {}) {
  const cents = depositCents(process.env.DEPOSIT_CENTS);
  const amount = `$${(cents / 100).toFixed(0)}`;
  const action = esc(goActionUrl(url));
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Pay your ${amount} booking deposit | First Deploy</title>
<style>body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f7f7f5;color:#111;margin:0;display:flex;min-height:100vh;align-items:center;justify-content:center}
main{background:#fff;max-width:420px;margin:24px;padding:32px;border-radius:14px;box-shadow:0 2px 16px rgba(0,0,0,.08);text-align:center}
h1{font-size:1.4rem;margin:0 0 8px}p{color:#444;line-height:1.5}button{font:inherit;font-weight:600;background:#111;color:#fff;border:0;border-radius:10px;padding:14px 22px;width:100%;cursor:pointer;margin-top:12px}
label{display:block;text-align:left;font-weight:600;font-size:.92rem;margin:10px 0 4px}input[type=email]{font:inherit;width:100%;box-sizing:border-box;padding:12px 14px;border:1px solid #bbb;border-radius:10px}
.err{color:#b00020;font-size:.9rem;text-align:left;margin:6px 0 0}.g{font-size:.88rem;color:#333;margin:10px 0 0}.hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}
a{color:#444;font-size:.9rem}
.r{text-align:left;background:#f7f7f5;border-radius:10px;padding:14px 16px;margin:14px 0}.r .h{font-weight:700;margin:0 0 6px;color:#111}.r ol{margin:0;padding-left:1.2rem;color:#333;font-size:.92rem;line-height:1.45}.r li{margin:.3rem 0}.r .q{font-size:.85rem;margin:8px 0 0}</style></head><body><main>
<h1>${amount} booking deposit</h1>
<p>This holds your First Deploy setup slot. It counts toward the $500 setup.</p>
<div class="r"><p class="h">What happens after your $250</p><ol>
<li><strong>You get a receipt right away.</strong> Stripe emails it the moment you pay.</li>
<li><strong>Daniel reaches out to schedule setup.</strong> You'll get a written plan with your go-live date before any work starts.</li>
<li><strong>We build and test your line with you.</strong> Setup is remote.</li>
<li><strong>The other $250 is due at completion, when your line goes live.</strong> The $100/mo starts then too, and you can cancel the monthly any time.</li>
</ol><p class="q">Questions first? Call <a href="tel:+13203356186">(320) 335-6186</a> and hear it answer.</p></div>
<form method="post" action="${action}">
<label for="email">Your email</label>
<input id="email" name="email" type="email" required autocomplete="email" maxlength="254" placeholder="you@yourbusiness.com" value="${esc(email)}"${error ? ' aria-invalid="true" aria-describedby="email-err"' : ""}>
${error ? `<p class="err" id="email-err" role="alert">${esc(error)}</p>` : ""}
<div class="hp" aria-hidden="true"><label for="company_website">Leave blank</label><input id="company_website" name="company_website" type="text" tabindex="-1" autocomplete="off"></div>
<button type="submit">Continue to secure checkout</button></form>
<p class="g">We use your email only to send your setup plan.</p>
<p><a href="/" rel="nofollow">Back to firstdeploy.ai</a></p>
</main></body>
<script src="/assets/ph.js" defer data-posthog-project="598301"></script>
<script>
document.addEventListener("submit",function(e){try{var f=e.target;if(!f||!f.tagName||f.tagName.toLowerCase()!=="form")return;var sku=(location.pathname.replace(/[/]+$/,"").split("/")||[]).pop();var fire=function(){if(window.posthog&&typeof posthog.capture==="function"){posthog.capture("buy_click",{sku:sku,product:sku,via:"go_confirm",site:location.hostname,$pathname:location.pathname,$host:location.host},{send_instantly:true,transport:"sendBeacon"});}};if(window.posthog)fire();else setTimeout(fire,50);}catch(err){}},true);
</script>
</html>`;
}
var config = { path: "/go/:name", method: ["GET", "HEAD", "POST"] };
export {
  config,
  go_default as default
};

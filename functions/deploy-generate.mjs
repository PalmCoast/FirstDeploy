// node_modules/@netlify/runtime-utils/dist/main.js
var getString = (input) => typeof input === "string" ? input : JSON.stringify(input);
var base64Decode = globalThis.Buffer ? (input) => Buffer.from(input, "base64").toString() : (input) => atob(input);
var base64Encode = globalThis.Buffer ? (input) => Buffer.from(getString(input)).toString("base64") : (input) => btoa(getString(input));
var getEnvironment = () => {
  const { Deno, Netlify: Netlify2, process: process2 } = globalThis;
  return Netlify2?.env ?? Deno?.env ?? {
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

// functions-src/deploy/shared.mjs
import { lookup } from "node:dns/promises";
import { createHash } from "node:crypto";
var ENGINE_VERSION = 9;
var BOT_UA = "FirstDeployBot/1.0 (+https://firstdeploy.ai/deploy)";
var CAPS = {
  maxPages: 6,
  // homepage + up to 5 same-domain pages
  maxBytesPerPage: 15e5,
  maxTextCharsPerPage: 14e3,
  // sent to the LLM / stored excerpt budget
  perRequestTimeoutMs: 12e3,
  crawlDeadlineMs: 5e4,
  // whole crawl budget; generation target stays < ~2 min
  maxRedirects: 4,
  generatePerIpPerHour: 5,
  chatPerIpPerMin: 30,
  dailyGenerateCap: 100
};
var DeployError = class extends Error {
  constructor(status, message, code = "") {
    super(message);
    this.status = status;
    this.code = code;
  }
};
var sleep2 = (ms) => new Promise((r) => setTimeout(r, ms));
var sha256 = (s) => createHash("sha256").update(String(s)).digest("hex");
var US_STATES = new Set(
  "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(" ")
);
function parseIpv4(host) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.every((n) => n >= 0 && n <= 255) ? parts : null;
}
function isPrivateIp(ip) {
  const v4 = parseIpv4(ip);
  if (v4) {
    const [a, b] = v4;
    return a === 0 || a === 10 || a === 127 || a === 172 && b >= 16 && b <= 31 || a === 192 && b === 168 || a === 169 && b === 254 || // link-local (cloud metadata)
    a === 100 && b >= 64 && b <= 127 || // CGNAT
    a >= 224;
  }
  const lower = String(ip).toLowerCase();
  if (lower.includes(":")) {
    if (lower === "::1" || lower === "::") return true;
    const mapped = /::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
    if (mapped) return isPrivateIp(mapped[1]);
    const first = parseInt(lower.split(":")[0] || "0", 16);
    if ((first & 65024) === 64512) return true;
    if ((first & 65472) === 65152) return true;
    if ((first & 65280) === 65280) return true;
    return false;
  }
  return true;
}
function validateBusinessUrl(raw) {
  let input = String(raw || "").trim();
  if (!input) throw new DeployError(400, "Paste a business website URL to continue.", "url_required");
  if (input.length > 500) throw new DeployError(400, "That URL is too long.", "url_too_long");
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(input) && !/^https?:\/\//i.test(input))
    throw new DeployError(400, "Only http:// and https:// website URLs can be crawled.", "url_scheme");
  if (!/^https?:\/\//i.test(input)) input = "https://" + input;
  let url;
  try {
    url = new URL(input);
  } catch {
    throw new DeployError(400, "That does not look like a valid website URL.", "url_invalid");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:")
    throw new DeployError(400, "Only http:// and https:// website URLs can be crawled.", "url_scheme");
  if (url.username || url.password)
    throw new DeployError(400, "URLs with embedded credentials are not allowed.", "url_credentials");
  const port = url.port ? Number(url.port) : url.protocol === "https:" ? 443 : 80;
  if (port !== 80 && port !== 443)
    throw new DeployError(400, "Only standard web ports (80/443) can be crawled.", "url_port");
  const host = url.hostname.toLowerCase().replace(/\.$/, "").replace(/^\[/, "").replace(/\]$/, "");
  if (!host || host.includes("_") && !/^[a-z0-9.-]+$/i.test(host))
    throw new DeployError(400, "That hostname is not valid.", "url_host");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".lan") || host.endsWith(".home") || host.endsWith(".corp"))
    throw new DeployError(400, "That address points inside a private network and cannot be crawled.", "url_private_host");
  if (parseIpv4(host) || host.includes(":")) {
    if (isPrivateIp(host))
      throw new DeployError(400, "That address is a private or reserved IP and cannot be crawled.", "url_private_ip");
  }
  url.hash = "";
  return url;
}
async function assertHostPublic(hostname, lookupFn = lookup) {
  const host = hostname.toLowerCase().replace(/\.$/, "").replace(/^\[/, "").replace(/\]$/, "");
  if (parseIpv4(host) || host.includes(":")) {
    if (isPrivateIp(host)) throw new DeployError(400, "That address is a private or reserved IP and cannot be crawled.", "url_private_ip");
    return [host];
  }
  let results;
  try {
    results = await lookupFn(host, { all: true, verbatim: true });
  } catch {
    throw new DeployError(502, "We could not resolve that website. Check the address and try again.", "dns_failed");
  }
  const ips = (Array.isArray(results) ? results : [results]).map((r) => typeof r === "string" ? r : r.address).filter(Boolean);
  if (!ips.length) throw new DeployError(502, "We could not resolve that website. Check the address and try again.", "dns_failed");
  if (ips.some((ip) => isPrivateIp(ip)))
    throw new DeployError(400, "That website resolves to a private network address and cannot be crawled.", "url_private_dns");
  return ips;
}
function parseRobots(text, botToken = "firstdeploybot") {
  const groups = [];
  let current = null;
  for (const rawLine of String(text || "").split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const idx = line.indexOf(":");
    if (idx < 0) continue;
    const field = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (field === "user-agent") {
      if (!current || current.rules.length || current.delay !== null) current = { agents: [], rules: [], delay: null };
      current.agents.push(value.toLowerCase());
      groups.push(current);
    } else if (current && field === "disallow") current.rules.push({ type: "disallow", path: value });
    else if (current && field === "allow") current.rules.push({ type: "allow", path: value });
    else if (current && field === "crawl-delay") {
      const n = Number(value);
      if (Number.isFinite(n)) current.delay = n;
    }
  }
  const wanted = botToken.toLowerCase();
  const group = groups.find((g) => g.agents.includes(wanted)) || groups.find((g) => g.agents.some((a) => wanted.startsWith(a) && a.length >= 4)) || groups.find((g) => g.agents.includes("*")) || null;
  const rules = group ? group.rules : [];
  return {
    crawlDelayMs: group?.delay ? Math.min(group.delay, 10) * 1e3 : 0,
    isAllowed(pathname) {
      let best = null;
      for (const r of rules) {
        if (!r.path) continue;
        if (pathname.startsWith(r.path) && (!best || r.path.length > best.path.length)) best = r;
      }
      return !(best && best.type === "disallow");
    }
  };
}
async function fetchText(startUrl, opts = {}) {
  const {
    timeoutMs = CAPS.perRequestTimeoutMs,
    maxBytes = CAPS.maxBytesPerPage,
    fetchImpl = fetch,
    lookupFn = lookup,
    contentTypeOk = null,
    headers = {}
  } = opts;
  let url = startUrl;
  for (let hop = 0; hop <= CAPS.maxRedirects; hop++) {
    await assertHostPublic(url.hostname, lookupFn);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let res;
    try {
      res = await fetchImpl(url.toString(), {
        method: "GET",
        redirect: "manual",
        signal: ctrl.signal,
        headers: { "user-agent": BOT_UA, accept: "text/html,application/xhtml+xml,text/plain;q=0.8,*/*;q=0.1", ...headers }
      });
    } catch (e) {
      clearTimeout(timer);
      if (e?.name === "AbortError") throw new DeployError(504, "That page took too long to respond.", "fetch_timeout");
      throw new DeployError(502, "We could not fetch that website.", "fetch_failed");
    }
    clearTimeout(timer);
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      if (hop === CAPS.maxRedirects) throw new DeployError(502, "That website redirects too many times.", "fetch_redirects");
      const next = validateBusinessUrl(new URL(res.headers.get("location"), url).toString());
      url = next;
      continue;
    }
    if (contentTypeOk && !contentTypeOk(res.headers.get("content-type") || "")) {
      try {
        await res.body?.cancel?.();
      } catch {
      }
      return { url, status: res.status, text: "", bytes: 0, truncated: false, skipped: "content-type" };
    }
    let text = "";
    let bytes = 0;
    let truncated = false;
    if (res.body && typeof res.body.getReader === "function") {
      const reader = res.body.getReader();
      const decoder = new TextDecoder("utf-8", { fatal: false });
      try {
        for (; ; ) {
          const { done, value } = await reader.read();
          if (done) break;
          bytes += value.byteLength;
          if (bytes > maxBytes) {
            truncated = true;
            text += decoder.decode(value.slice(0, Math.max(0, value.byteLength - (bytes - maxBytes))), { stream: true });
            try {
              await reader.cancel();
            } catch {
            }
            break;
          }
          text += decoder.decode(value, { stream: true });
        }
        text += decoder.decode();
      } catch {
      }
    } else {
      const raw = await res.text();
      bytes = new TextEncoder().encode(raw).length;
      truncated = bytes > maxBytes;
      text = truncated ? raw.slice(0, maxBytes) : raw;
    }
    return { url, status: res.status, text, bytes, truncated };
  }
  throw new DeployError(502, "That website redirects too many times.", "fetch_redirects");
}
var htmlContentOk = (ct) => /text\/html|application\/xhtml\+xml/i.test(ct);
var NAMED_ENTITIES = {
  aacute: "\xE1",
  Aacute: "\xC1",
  agrave: "\xE0",
  Agrave: "\xC0",
  acirc: "\xE2",
  Acirc: "\xC2",
  auml: "\xE4",
  Auml: "\xC4",
  aring: "\xE5",
  Aring: "\xC5",
  atilde: "\xE3",
  Atilde: "\xC3",
  aelig: "\xE6",
  AElig: "\xC6",
  ccedil: "\xE7",
  Ccedil: "\xC7",
  eacute: "\xE9",
  Eacute: "\xC9",
  egrave: "\xE8",
  Egrave: "\xC8",
  ecirc: "\xEA",
  Ecirc: "\xCA",
  euml: "\xEB",
  Euml: "\xCB",
  iacute: "\xED",
  Iacute: "\xCD",
  igrave: "\xEC",
  igrave_: "\xEC",
  Igrave: "\xCC",
  icirc: "\xEE",
  Icric: "\xCE",
  iuml: "\xEF",
  Iuml: "\xCF",
  ntilde: "\xF1",
  Ntilde: "\xD1",
  oacute: "\xF3",
  Oacute: "\xD3",
  ograve: "\xF2",
  Ograve: "\xD2",
  ocirc: "\xF4",
  Ocirc: "\xD4",
  ouml: "\xF6",
  Ouml: "\xD6",
  oslash: "\xF8",
  Oslash: "\xD8",
  otilde: "\xF5",
  Otilde: "\xD5",
  uacute: "\xFA",
  Uacute: "\xDA",
  ugrave: "\xF9",
  Ugrave: "\xD9",
  ucirc: "\xFB",
  Ucirc: "\xDB",
  uuml: "\xFC",
  Uuml: "\xDC",
  yacute: "\xFD",
  Yacute: "\xDD",
  yuml: "\xFF",
  Yuml: "\u0178",
  szlig: "\xDF",
  lsquo: "\u2018",
  rsquo: "\u2019",
  ldquo: "\u201C",
  rdquo: "\u201D",
  sbquo: "\u201A",
  bdquo: "\u201E",
  laquo: "\xAB",
  raquo: "\xBB",
  ndash: "\u2013",
  mdash: "\u2014",
  hellip: "\u2026",
  middot: "\xB7",
  bull: "\u2022",
  deg: "\xB0",
  copy: "\xA9",
  reg: "\xAE",
  trade: "\u2122",
  euro: "\u20AC",
  pound: "\xA3",
  cent: "\xA2",
  curren: "\xA4",
  amp: "&",
  AMP: "&",
  lt: "<",
  LT: "<",
  gt: ">",
  GT: ">",
  quot: '"',
  QUOT: '"',
  apos: "'",
  nbsp: " ",
  iexcl: "\xA1",
  iquest: "\xBF",
  times: "\xD7",
  divide: "\xF7",
  plusmn: "\xB1",
  micro: "\xB5",
  para: "\xB6",
  sect: "\xA7"
};
function decodeEntities(s) {
  return String(s || "").replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10))).replace(/&([A-Za-z]+);/g, (m, name) => NAMED_ENTITIES[name] ?? m);
}
var cleanText = (s) => decodeEntities(s).replace(/[\s\u00a0]+/g, " ").trim();
function attr(tag, name) {
  const m = new RegExp(`${name}\\s*=\\s*"([^"]*)"|${name}\\s*=\\s*'([^']*)'`, "i").exec(tag);
  return m ? decodeEntities(m[1] ?? m[2] ?? "") : "";
}
function extractPage(html, pageUrl) {
  const raw = String(html || "");
  const title = cleanText((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(raw)?.[1] || "").replace(/<[^>]+>/g, " "));
  let metaDescription = "";
  let ogSiteName = "";
  let ogTitle = "";
  let ogDescription = "";
  const metaItems = [];
  for (const m of raw.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    const name = (attr(tag, "name") || attr(tag, "property")).toLowerCase();
    if (name === "description") metaDescription = attr(tag, "content");
    else if (name === "og:site_name") ogSiteName = attr(tag, "content");
    else if (name === "og:title") ogTitle = attr(tag, "content");
    else if (name === "og:description" || name === "twitter:description") ogDescription = attr(tag, "content");
    const itemprop = attr(tag, "itemprop").toLowerCase();
    if (itemprop) metaItems.push({ itemprop, content: attr(tag, "content") });
  }
  if (!metaDescription) metaDescription = ogDescription;
  const jsonld = [];
  for (const m of raw.matchAll(/<script[^>]+type\s*=\s*"application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const parsed = JSON.parse(m[1].trim());
      const items = Array.isArray(parsed) ? parsed : parsed?.["@graph"] ? parsed["@graph"] : [parsed];
      for (const it of items) if (it && typeof it === "object") jsonld.push(it);
    } catch {
    }
  }
  const headings = [];
  for (const m of raw.matchAll(/<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1>/gi)) {
    const t = cleanText(m[2].replace(/<[^>]+>/g, " "));
    if (t && t.length <= 120) headings.push(t);
  }
  const listItems = [];
  const navItems = [];
  const bodyOnly = raw.replace(/<(nav|header|footer)\b[\s\S]*?<\/\1>/gi, " ");
  for (const m of bodyOnly.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
    const t = cleanText(m[1].replace(/<[^>]+>/g, " "));
    if (t && t.length >= 3 && t.length <= 80) listItems.push(t);
  }
  for (const m of raw.matchAll(/<(nav|header|footer)\b[\s\S]*?<\/\1>/gi)) {
    for (const li of m[0].matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
      const t = cleanText(li[1].replace(/<[^>]+>/g, " "));
      if (t && t.length >= 3 && t.length <= 80) navItems.push(t);
    }
  }
  const embedded = collectEmbeddedFacts(raw, metaItems);
  const links = [];
  const telHrefs = [];
  const mailtoHrefs = [];
  for (const m of raw.matchAll(/<a\b[^>]*>/gi)) {
    const href = attr(m[0], "href");
    if (!href) continue;
    if (/^tel:/i.test(href)) telHrefs.push(href.replace(/^tel:/i, ""));
    else if (/^mailto:/i.test(href)) mailtoHrefs.push(href.replace(/^mailto:/i, "").split("?")[0]);
    else links.push(href);
  }
  const detailFaqs = [];
  for (const m of raw.matchAll(/<details\b[^>]*>([\s\S]*?)<\/details>/gi)) {
    const q = cleanText((/<summary[^>]*>([\s\S]*?)<\/summary>/i.exec(m[1])?.[1] || "").replace(/<[^>]+>/g, " "));
    const a = cleanText(m[1].replace(/<summary[^>]*>[\s\S]*?<\/summary>/i, "").replace(/<[^>]+>/g, " "));
    if (q && a) detailFaqs.push({ q, a: a.slice(0, 600) });
  }
  let body = raw.replace(/<script\b[\s\S]*?<\/script>/gi, " ").replace(/<style\b[\s\S]*?<\/style>/gi, " ").replace(/<noscript\b[\s\S]*?<\/noscript>/gi, " ").replace(/<!--[\s\S]*?-->/g, " ");
  body = body.replace(/<\/(p|div|li|h[1-6]|section|article|tr|dt|dd)>/gi, "\n").replace(/<br\s*\/?>/gi, "\n");
  const text = decodeEntities(body.replace(/<[^>]+>/g, " ")).split("\n").map((l) => l.replace(/[ \t]+/g, " ").trim()).filter((l) => l.length >= 2).join("\n");
  const serviceLines = [];
  {
    const seenSvc = /* @__PURE__ */ new Set();
    const addSvc = (s) => {
      const v = cleanText(s).replace(/^[-•·*]\s*/, "").trim();
      if (v.length >= 3 && v.length <= 80 && !seenSvc.has(v.toLowerCase())) {
        seenSvc.add(v.toLowerCase());
        serviceLines.push(v);
      }
    };
    let inServices = false;
    let run = 0;
    for (const line of text.split("\n")) {
      if (/^(our\s+)?(services|offerings|specialities|specialties|treatments)\s*:?$/i.test(line)) {
        inServices = true;
        run = 0;
        continue;
      }
      if (inServices) {
        if (/^&?\s*more!?$/i.test(line)) {
          inServices = false;
          continue;
        }
        addSvc(line);
        if (++run >= 12) inServices = false;
        continue;
      }
      const dash = line.match(/^[-•·*]\s*(.+)$/);
      if (dash) addSvc(dash[1]);
    }
  }
  const dataText = [
    ...embedded.names,
    ...embedded.phones,
    ...embedded.emails,
    ...embedded.hours,
    ...embedded.services,
    ...embedded.addresses.flatMap((a) => [a.city, a.region, a.country].filter(Boolean)),
    ...metaItems.map((m) => m.content)
  ].filter(Boolean).join(" ").slice(0, 8e3);
  return {
    url: pageUrl,
    title,
    metaDescription: cleanText(metaDescription),
    ogSiteName: cleanText(ogSiteName),
    ogTitle: cleanText(ogTitle),
    headings,
    listItems,
    serviceLines,
    navItems,
    links,
    telHrefs,
    mailtoHrefs,
    jsonld,
    embedded,
    dataText,
    detailFaqs,
    text
  };
}
function collectEmbeddedFacts(raw, metaItems = []) {
  const out = { names: [], phones: [], emails: [], hours: [], addresses: [], services: [] };
  const seen = { names: /* @__PURE__ */ new Set(), phones: /* @__PURE__ */ new Set(), emails: /* @__PURE__ */ new Set(), hours: /* @__PURE__ */ new Set(), services: /* @__PURE__ */ new Set() };
  const add = (bucket, v) => {
    const s = cleanText(v);
    if (s && !seen[bucket].has(s)) {
      seen[bucket].add(s);
      out[bucket].push(s);
    }
  };
  for (const m of metaItems) {
    if (m.itemprop === "telephone") add("phones", m.content);
    else if (m.itemprop === "email") add("emails", m.content);
    else if (m.itemprop === "name") add("names", m.content);
    else if (m.itemprop === "addresslocality" || m.itemprop === "addressregion") {
      const cur = out.addresses[out.addresses.length - 1] || (out.addresses[0] = { city: null, region: null, country: null });
      if (m.itemprop === "addresslocality") cur.city = cleanText(m.content) || null;
      else cur.region = cleanText(m.content) || null;
    }
  }
  let nodes = 0;
  const walk = (value, depth) => {
    if (!value || depth > 14 || nodes++ > 8e3) return;
    if (Array.isArray(value)) {
      for (const v of value) walk(v, depth + 1);
      return;
    }
    if (typeof value !== "object") return;
    const keys = Object.keys(value);
    const city = value.addressLocality || value.city;
    const region = value.addressRegion || value.state || value.region;
    if (city || region) {
      const addr = { city: cleanText(city || "") || null, region: cleanText(region || "") || null, country: cleanText(value.addressCountry || value.country || "") || null };
      if (!out.addresses.some((a) => a.city === addr.city && a.region === addr.region)) out.addresses.push(addr);
    }
    const businessish = Boolean(value.address || value.telephone || value.phone || value["@type"]);
    for (const k of keys) {
      const lk = k.toLowerCase();
      const v = value[k];
      if (typeof v === "string") {
        if (["telephone", "phone", "phonenumber", "phone_number", "mobile", "tel"].includes(lk)) add("phones", v);
        else if (lk === "email" || lk === "emailaddress") add("emails", v);
        else if (lk === "openinghours" || lk === "hours") add("hours", v);
        else if (businessish && ["name", "storename", "businessname", "locationname"].includes(lk)) add("names", v);
      } else if (Array.isArray(v)) {
        if (lk === "openinghours" || lk === "hours") {
          for (const s of v) if (typeof s === "string") add("hours", s);
        } else if (["services", "service", "offerings", "specialties", "categories"].includes(lk)) {
          for (const s of v) {
            if (typeof s === "string") add("services", s);
            else if (s && typeof s === "object" && typeof s.name === "string") add("services", s.name);
          }
        }
        walk(v, depth + 1);
      } else if (v && typeof v === "object") walk(v, depth + 1);
    }
  };
  for (const m of raw.matchAll(/<script\b[^>]*(?:type\s*=\s*"application\/(?:ld\+)?json"|id\s*=\s*"__NEXT_DATA__")[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      walk(JSON.parse(m[1].trim()), 0);
    } catch {
    }
  }
  for (const m of raw.matchAll(/"addressLocality"\s*:\s*"([^"]{1,60})"/g)) {
    if (!out.addresses.some((a) => a.city === cleanText(m[1]))) out.addresses.push({ city: cleanText(m[1]), region: null, country: null });
  }
  for (const m of raw.matchAll(/"(?:telephone|phone)"\s*:\s*"([^"]{7,30})"/gi)) add("phones", m[1]);
  for (const m of raw.matchAll(/"openingHours"\s*:\s*\[([^\]]{0,400})\]/g)) {
    for (const s of m[1].matchAll(/"([^"]{3,80})"/g)) add("hours", s[1]);
  }
  return out;
}
var normalizePhone = (raw) => {
  const digits = String(raw || "").replace(/\D/g, "");
  const ten = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  if (ten.length !== 10) return null;
  return { display: `(${ten.slice(0, 3)}) ${ten.slice(3, 6)}-${ten.slice(6)}`, digits: ten };
};
function extractPhones(page) {
  const found = /* @__PURE__ */ new Map();
  for (const href of page.telHrefs || []) {
    const p = normalizePhone(href);
    if (p) found.set(p.digits, p.display);
  }
  const re = /(?:\+?1[\s.-]?)?(\(?\d{3}\)?)[\s.-](\d{3})[\s.-](\d{4})\b/g;
  for (const m of (page.text + "\n" + (page.dataText || "")).matchAll(re)) {
    const p = normalizePhone(m[0]);
    if (p && !/^555/.test(p.digits.slice(3))) found.set(p.digits, p.display);
  }
  for (const ph of page.embedded?.phones || []) {
    const p = normalizePhone(ph);
    if (p) found.set(p.digits, p.display);
  }
  return [...found.values()];
}
function extractEmails(page) {
  const found = /* @__PURE__ */ new Set();
  const re = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
  const candidates = [...page.mailtoHrefs || [], ...page.embedded?.emails || [], ...page.text.matchAll(re), ...(page.dataText || "").matchAll(re)];
  for (const c of candidates) {
    const e = String(c?.[0] ?? c).trim().toLowerCase();
    if (!e || /example\.|@2x\.|\.png$|\.jpg$|sentry|wixpress|domain\.com/i.test(e)) continue;
    if (/^[a-z0-9._%+-]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(e)) found.add(e);
  }
  return [...found];
}
var DAY_LINE_RE = /\b(mon|tue|wed|thu|fri|sat|sun|monday|tuesday|wednesday|thursday|friday|saturday|sunday)s?\b/i;
function extractHours(pages) {
  const lines = [];
  const seen = /* @__PURE__ */ new Set();
  const push = (s) => {
    const t = cleanText(s);
    if (t && t.length >= 8 && t.length <= 160 && !seen.has(t)) {
      seen.add(t);
      lines.push(t);
    }
  };
  for (const page of pages) {
    for (const item of page.jsonld || []) {
      const oh = item.openingHours || item.openingHoursSpecification;
      if (Array.isArray(oh)) oh.forEach((o) => push(typeof o === "string" ? o : `${o?.dayOfWeek || ""} ${o?.opens || ""}-${o?.closes || ""}`));
      else if (typeof oh === "string") push(oh);
    }
    for (const h of page.embedded?.hours || []) push(h);
    for (const line of page.text.split("\n")) {
      if (DAY_LINE_RE.test(line) && /(\d\s*(am|pm|:\d{2})|\bclosed\b|24\s*hours?)/i.test(line)) push(line);
      if (lines.length >= 10) break;
    }
    if (lines.length >= 10) break;
  }
  return lines.slice(0, 8);
}
var DAY_ORDER = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
var DAY_TOKEN = { mo: "Mon", mon: "Mon", tu: "Tue", tue: "Tue", we: "Wed", wed: "Wed", th: "Thu", thu: "Thu", fr: "Fri", fri: "Fri", sa: "Sat", sat: "Sat", su: "Sun", sun: "Sun" };
function parseDayTime(hourStr, minStr, mer) {
  let hour = parseInt(hourStr, 10);
  const min = minStr ? parseInt(minStr, 10) : 0;
  const mm = min ? `:${String(min).padStart(2, "0")}` : "";
  return {
    hour,
    suffix: mer ? mer.toLowerCase() : null,
    label: `${hour}${mm}${mer || ""}`,
    bare: `${hour}${mm}`,
    withSuffix(s) {
      return `${hour}${mm}${s}`;
    }
  };
}
function formatHours(lines) {
  const list = (lines || []).map((l) => String(l || "").trim()).filter(Boolean);
  if (!list.length) return "";
  const expandFullDays = (s) => s.replace(/monday/g, " mon ").replace(/tuesday/g, " tue ").replace(/wednesday/g, " wed ").replace(/thursday/g, " thu ").replace(/friday/g, " fri ").replace(/saturday/g, " sat ").replace(/sunday/g, " sun ");
  const byDay = /* @__PURE__ */ new Map();
  for (const raw of list) {
    const line = expandFullDays(raw.toLowerCase());
    const hits = [...line.matchAll(/\b(mon|tue|wed|thu|fri|sat|sun|mo|tu|we|th|fr|sa|su)\b/g)];
    if (!hits.length) continue;
    const consumed = /* @__PURE__ */ new Set();
    for (let i = 0; i < hits.length; i++) {
      if (consumed.has(i)) continue;
      const hit = hits[i];
      let days = [DAY_TOKEN[hit[1]]];
      let segEnd = i + 1 < hits.length ? hits[i + 1].index : line.length;
      const rangeM = line.slice(hit.index).match(/^\s*(?:mon|tue|wed|thu|fri|sat|sun|mo|tu|we|th|fr|sa|su)\s*(?:-|–|—|\bto\b|\bthrough\b)\s*(mon|tue|wed|thu|fri|sat|sun|mo|tu|we|th|fr|sa|su)\b/);
      if (rangeM) {
        const a = DAY_ORDER.indexOf(DAY_TOKEN[hit[1]]);
        const b = DAY_ORDER.indexOf(DAY_TOKEN[rangeM[1]]);
        if (b >= a) {
          days = DAY_ORDER.slice(a, b + 1);
          if (i + 1 < hits.length) consumed.add(i + 1);
          segEnd = i + 2 < hits.length ? hits[i + 2].index : line.length;
        }
      }
      const seg = line.slice(hit.index, segEnd);
      let value = null;
      if (/\bclosed\b|\bclose\b/.test(seg)) {
        value = "closed";
      } else {
        const tm = seg.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:-|–|—|\bto\b)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/);
        if (!tm) continue;
        let start = parseDayTime(tm[1], tm[2], tm[3]);
        let end = parseDayTime(tm[4], tm[5], tm[6]);
        if (!start.suffix && end.suffix) {
          const s = start.hour > end.hour ? end.suffix === "pm" ? "am" : "pm" : end.suffix;
          start = { ...start, suffix: s, label: start.withSuffix(s) };
        }
        if (!end.suffix && start.suffix) {
          const s = end.hour <= start.hour && end.hour !== 12 ? start.suffix === "pm" ? "am" : "pm" : start.suffix;
          end = { ...end, suffix: s, label: end.withSuffix(s) };
        }
        if (!start.suffix && !end.suffix) {
          const f = (t) => {
            const h = t.hour;
            const mm = t.label.includes(":") ? t.label.slice(t.label.indexOf(":")) : "";
            if (h === 0) return `12${mm}am`;
            if (h < 12) return `${h}${mm}am`;
            if (h === 12) return `12${mm}pm`;
            return `${h - 12}${mm}pm`;
          };
          const fa = f(start);
          const fb = f(end);
          value = fa.endsWith("am") === fb.endsWith("am") ? `${fa.replace(/am|pm$/, "")}\u2013${fb}` : `${fa}\u2013${fb}`;
        } else {
          value = start.suffix === end.suffix ? `${start.bare}\u2013${end.label}` : `${start.label}\u2013${end.label}`;
        }
      }
      for (const d of days) byDay.set(d, value);
    }
  }
  if (!byDay.size) return list.join("; ");
  const segs = [];
  for (const d of DAY_ORDER) {
    const v = byDay.get(d);
    if (v === void 0) {
      continue;
    }
    const lastSeg = segs[segs.length - 1];
    if (lastSeg && lastSeg.value === v && DAY_ORDER.indexOf(lastSeg.days[lastSeg.days.length - 1]) === DAY_ORDER.indexOf(d) - 1) lastSeg.days.push(d);
    else segs.push({ value: v, days: [d] });
  }
  if (segs.length > 1) {
    const f = segs[0];
    const l = segs[segs.length - 1];
    if (f.value === "closed" && l.value === "closed") {
      segs[0] = { value: "closed", days: [...l.days, ...f.days] };
      segs.pop();
    }
  }
  const fmtDays = (ds) => ds.length === 1 ? ds[0] : `${ds[0]}\u2013${ds[ds.length - 1]}`;
  const open = segs.filter((s) => s.value !== "closed").map((s) => `${fmtDays(s.days)} ${s.value}`);
  const closed = segs.filter((s) => s.value === "closed").map((s) => `closed ${fmtDays(s.days)}`);
  return [...open, ...closed].join("; ");
}
function extractLocation(pages) {
  for (const page of pages) {
    for (const item of page.jsonld || []) {
      const addr = item.address;
      const cities = Array.isArray(addr) ? addr : [addr].filter(Boolean);
      for (const a of cities) {
        if (a && typeof a === "object" && (a.addressLocality || a.addressRegion)) {
          return {
            city: cleanText(a.addressLocality || "") || null,
            region: cleanText(a.addressRegion || "") || null,
            country: cleanText(a.addressCountry || "") || null
          };
        }
      }
    }
  }
  for (const page of pages) {
    for (const a of page.embedded?.addresses || []) {
      if (a.city || a.region) return { city: a.city || null, region: a.region || null, country: a.country || null };
    }
  }
  const counts = /* @__PURE__ */ new Map();
  const re = /\b([A-Z][a-zA-Z.'-]+(?:\s[A-Z][a-zA-Z.'-]+)?),\s*([A-Z]{2})\b/g;
  const blocked = /* @__PURE__ */ new Set(["mon", "tue", "wed", "thu", "fri", "sat", "sun", "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]);
  for (const page of pages) {
    for (const m of page.text.matchAll(re)) {
      const city2 = m[1].trim();
      if (!US_STATES.has(m[2]) || blocked.has(city2.toLowerCase().split(" ")[0])) continue;
      const key = `${city2}|${m[2]}`;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  if (!best) return { city: null, region: null, country: null };
  const [city, region] = best[0].split("|");
  return { city, region, country: "US" };
}
var GENERIC_HEADINGS = /* @__PURE__ */ new Set([
  "home",
  "menu",
  "navigation",
  "search",
  "login",
  "sign in",
  "cart",
  "welcome to our website",
  "contact us",
  "contact",
  "get in touch",
  "learn more",
  "read more",
  "our services",
  "services",
  "about us",
  "about",
  "store details",
  "business hours",
  "find us",
  "subscribe to our mailing list",
  "our offering",
  "awards",
  "learning center",
  "compare systems",
  "compare",
  "resources",
  "blog",
  "news",
  "careers",
  "support",
  "shop",
  "collections",
  "products",
  "systems",
  "view all",
  "see all",
  "shop all",
  "gift cards",
  "learn",
  "company",
  "faq",
  "reviews"
]);
function serviceJunkReason(raw, heading = false) {
  const t = cleanText(raw).replace(/[·•|]+$/, "").replace(/[:.]$/, "").trim();
  const key = t.toLowerCase();
  const words = t.split(/\s+/).filter(Boolean);
  if (t.length < 3 || t.length > 56) return "too long or too short";
  if (GENERIC_HEADINGS.has(key)) return "generic label";
  if (/^(home|menu|search|cart)\b/i.test(t)) return "navigation label";
  if (/^(call|subscribe|find us|send us)\b/i.test(t)) return "call-to-action, not a service";
  if (/^(reserve|book a|make a reservation)\b/i.test(t)) return "booking prompt, not a service";
  if (/\byou(r)?\b/i.test(t)) return "second-person marketing/CTA line";
  if (/\b(gluten[- ]free|vegan options?|vegetarian options?|substitutions?)\b/i.test(t) || /\badd\s+\$\d/i.test(t))
    return "dietary/menu modifier note, not a service";
  if (/book online|schedule online|\(\d{3}\)|\d{3}[-.]\d{4}/i.test(t)) return "booking prompt or phone number";
  if (/\b(subscribe|sign up|join our|follow us|get directions)\b/i.test(t)) return "call-to-action, not a service";
  if (/\b(yelp|tripadvisor|google reviews?|testimonials?)\b/i.test(t)) return "review/footer label";
  if (/\(pdf\)|\bmanuals?\b/i.test(t)) return "document, not a service";
  if (/\bwarrant(y|ies)\b|\bfree shipping\b|\bcustomers? say\b|\b\d+-\s*day returns?\b/i.test(t)) return "trust/conversion badge, not a service";
  if (/\btalk to\b/i.test(t)) return "utility link, not a service";
  if (/^(support|help)\b/i.test(t)) return "support/help hub label, not a service";
  if (/\b(support|help)\s*(?:&|and)\b/i.test(t) && /\b(center|centre|hub)\b/i.test(t)) return "support/help hub label, not a service";
  if (/^(why|where|when|who|how)\b/i.test(t)) return "question heading, not a service name";
  if (/^our\b[^.]{0,30}\b(experience|commitment|story|journey|mission|history|values|promise)\b/i.test(t))
    return "about/story heading, not a service";
  if (/\btiers?\s+only\b/i.test(t) || heading && words.length >= 4 && /\bonly$/i.test(t))
    return "table row/spec phrase, not a service";
  if (/\bstage\b/i.test(t) && /,/.test(t)) return "table row/spec phrase, not a service";
  if (heading && /,/.test(t) && words.length >= 5) return "table row/spec phrase, not a service";
  if (/\b(everywhere|anywhere)\b/i.test(t)) return "benefit outcome line, not a service";
  if (/\binstallation\s+(guide|manual)\b/i.test(t)) return "installation-guide title, not a service";
  if (/\b(condos?|townhouses?|apartments?|utility closets?|limited-space)\b/i.test(t) && !/\b(cleaning|repair|treatment|installation|filtration|systems?|softeners?|service)\b/i.test(t))
    return "home-type/audience label, not a service";
  if (/\b(party|event|fundraiser|new years? eve|christmas|halloween)\b/i.test(t)) return "event name, not an offering";
  if (/^(last|latest|new)\s+(yelp|reviews?|news|blog|post)/i.test(t)) return "news/footer label";
  if (/!/.test(t)) return "exclamatory marketing line";
  if (/\.\s/.test(t)) return "multi-sentence marketing line";
  const contentWords = words.filter((w) => w !== "&" && !/^\$?\d/.test(w));
  if (contentWords.length > 6) return "sentence, not a service name";
  if (/[.!?]$/.test(t) && words.length > 3) return "sentence-like heading";
  if (/^about\b/i.test(t) && words.length > 2) return "about-blurb, not a service";
  if (heading) {
    if (/\b(better|best|benefits?|less|fewer)\b/i.test(t)) return "benefit claim, not a service name";
    if (/^(reduces|protects|eliminates|prevents|stops|kills|removes|enjoy|discover|find|get|make|save|turn|keep|bring|say|experience)\b/i.test(t))
      return "verb-led benefit heading, not a service name";
    if (/\b(was|were|is|are|has been|have been)\b/i.test(t) && words.length >= 4)
      return "sentence heading, not a service name";
    if (/\?$/.test(t)) return "question heading, not a service name";
    if (/^(troubleshooting|still stuck|need help)\b/i.test(t)) return "support/help hub label, not a service";
    if (/^(change|replace|check|turn|open|run|insert|remove|install)\b/i.test(t)) return "instruction heading, not a service name";
    if (/\bmaintenance schedule\b/i.test(t)) return "support/guide heading, not a service name";
    if (/\b(after the sale|here after|we'?re here)\b/i.test(t)) return "support slogan heading, not a service name";
    if (t.includes("'+") || /[{}<>\\]/.test(t) || /\b(var|function|return|document)\b/.test(t)) return "code fragment heading, not a service name";
    if (/\binstallation\b/i.test(t)) return "installation-guide title, not a service";
    if (/\b(guide|instructions?)\b/i.test(t)) return "guide/document title, not a service";
    if (/\b(blog|finder|glance|affiliate|news)\b/i.test(t)) return "nav/content label, not a service";
    if (/^(email|phone|address|quick help|returns address|send a message)$/i.test(t)) return "utility/contact label, not a service";
    if (/\b(privacy policy|terms of|return policy|shipping policy)\b/i.test(t)) return "policy/footer label, not a service";
  }
  return null;
}
var PRODUCT_PAGE_RE = /\b(products?|collections?|shop|services?|specialit\w*|offerings?|menu|treatments?)\b/i;
function jsonldProductNames(pages) {
  const out = [];
  const walk = (node, depth) => {
    if (!node || depth > 8 || out.length > 40) return;
    if (Array.isArray(node)) {
      for (const v of node) walk(v, depth + 1);
      return;
    }
    if (typeof node !== "object") return;
    const types = [].concat(node["@type"] || []);
    if (types.some((t) => /^(product|service)$/i.test(String(t))) && typeof node.name === "string") out.push(node.name);
    for (const v of Object.values(node)) walk(v, depth + 1);
  };
  for (const page of pages) for (const item of page.jsonld || []) walk(item, 0);
  return out;
}
function extractServices(pages, { max = 10, preferredOnly = false } = {}) {
  const found = [];
  const seen = /* @__PURE__ */ new Set();
  const casingProtected = protectedCasingTokens(pages);
  const brandProtected = brandCasingTokens(pages);
  const collectMax = max * 2;
  const finalizeServices = (list) => {
    const priced = list.filter((s) => /\$\d/.test(s));
    const rest = list.filter((s) => !/\$\d/.test(s));
    const mergeStop = /* @__PURE__ */ new Set(["and", "the", "of", "with", "a", "s", "hair"]);
    const pricedSets = priced.map(serviceStemSet);
    const keptCats = rest.filter((cat) => {
      const distinctive = [...serviceStemSet(cat)].filter((tok) => !mergeStop.has(tok));
      return !pricedSets.some((ps) => {
        const covered = distinctive.filter((tok) => ps.has(tok)).length;
        return distinctive.length >= 2 && covered >= 2 && covered >= distinctive.length * 0.6;
      });
    });
    const merged = [...keptCats, ...priced];
    const seenOut = /* @__PURE__ */ new Set();
    return merged.filter((s) => {
      const k = s.toLowerCase();
      if (seenOut.has(k)) return false;
      seenOut.add(k);
      return true;
    }).slice(0, max);
  };
  const push = (raw, heading = false, nav = false) => {
    const t = titleCaseServiceName(normalizeOddCasing(cleanText(raw).replace(/[·•|]+$/, "").replace(/[:.]$/, "").trim(), casingProtected), brandProtected);
    const key = t.toLowerCase();
    if (!t || seen.has(key) || found.length >= collectMax) return;
    if (serviceJunkReason(t, heading)) return;
    if (nav && /^(city|well|county|municipal)\s+water$/i.test(t)) return;
    if (nav && /^(compare|find|learning|resources?|get started|book now)\b/i.test(t)) return;
    if (nav && (t.split(/\s+/).length < 2 || /\b(help|support|returns?|shipping|email|call us|contact|login|sign in|account|cart)\b/i.test(t))) return;
    seen.add(key);
    found.push(t);
  };
  const done = () => found.length >= collectMax;
  for (const page of pages) {
    for (const item of page.jsonld || []) {
      const offers = item.makesOffer || item.hasOfferCatalog?.itemListElement || item.offers;
      const list = Array.isArray(offers) ? offers : offers ? [offers] : [];
      for (const o of list) {
        if (typeof o === "string") push(o);
        else if (o?.itemOffered?.name) push(o.itemOffered.name);
        else if (o?.itemListElement) for (const e of o.itemListElement) push(e?.name || e?.item?.name || "");
      }
    }
    if (done()) return finalizeServices(found);
  }
  for (const n of jsonldProductNames(pages)) push(n);
  if (done()) return finalizeServices(found);
  for (const page of pages) for (const s of page.embedded?.services || []) push(s);
  if (done()) return finalizeServices(found);
  for (const page of pages) for (const n of page.navItems || []) push(n, true, true);
  if (done()) return finalizeServices(found);
  for (const page of pages) for (const s of page.serviceLines || []) push(s);
  if (done()) return finalizeServices(found);
  for (const page of pages) {
    if (!PRODUCT_PAGE_RE.test(page.url || "")) continue;
    for (const li of page.listItems || []) push(li);
    for (const h of page.headings || []) push(h, true);
    if (done()) return finalizeServices(found);
  }
  if (preferredOnly) return finalizeServices(found);
  for (const page of pages) for (const li of page.listItems || []) push(li);
  if (done()) return finalizeServices(found);
  for (const page of pages) for (const h of page.headings || []) push(h, true);
  return finalizeServices(found);
}
function preferredServices(pages) {
  return extractServices(pages, { preferredOnly: true });
}
var serviceStemSet = (s) => new Set(
  normalizeForGround(s).split(" ").filter(Boolean).flatMap((w) => w === "haircut" || w === "haircuts" ? ["hair", "cut"] : [w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w])
);
function dedupeOverlappingServices(list) {
  const items = list || [];
  const sets = items.map(serviceStemSet);
  const isSpecific = items.map((s) => /\b(women|men|ladies|gentlemen|gents)\b/i.test(normalizeForGround(s)) || /\$\d/.test(String(s)));
  const subsetOf = (a, b) => a.size >= 2 && a.size < b.size && [...a].every((tok) => b.has(tok));
  const afterUmbrella = items.filter((s, i) => !sets.some((other, j) => j !== i && subsetOf(sets[i], other) && (isSpecific[j] || other.size >= sets[i].size + 2)));
  const survivingSets = afterUmbrella.filter((s) => !/\$\d/.test(String(s))).map(serviceStemSet);
  return afterUmbrella.filter((s, i) => {
    if (!/\$\d/.test(String(s))) return true;
    const set = serviceStemSet(s);
    if (afterUmbrella.includes(s) && items.some((o, j) => /\b(women|men|ladies|gentlemen|gents)\b/i.test(normalizeForGround(o)) && subsetOf(serviceStemSet(o), set))) return true;
    return !survivingSets.some((gs) => gs.size >= 2 && [...gs].every((tok) => set.has(tok)));
  });
}
var QUESTION_START_RE = /^(what|where|when|who|whom|why|how|do|does|did|are|is|can|could|will|would|should|have|has|may)\b/i;
var NONQUESTION_CTA_RE = /^(feel like|still|ready|not sure|unsure|looking|feeling|come|visit|stop by|call|text|book|get|learn|see you|want to|need to)\b/i;
function isQuestionLike(q) {
  const t = String(q || "").trim();
  if (QUESTION_START_RE.test(t)) return true;
  return !NONQUESTION_CTA_RE.test(t);
}
function extractFaqs(pages) {
  const faqs = [];
  const seen = /* @__PURE__ */ new Set();
  const push = (q, a, sourceUrl) => {
    const question = cleanText(q).replace(/\?+$/, "") + "?";
    const answer = cleanText(a);
    const key = question.toLowerCase();
    if (!isQuestionLike(question)) return;
    if (question.length < 8 || answer.length < 10 || seen.has(key)) return;
    seen.add(key);
    faqs.push({ q: question, a: answer.slice(0, 600), sourceUrl });
  };
  for (const page of pages) {
    for (const item of page.jsonld || []) {
      if (item["@type"] !== "FAQPage") continue;
      for (const e of item.mainEntity || []) push(e?.name || "", e?.acceptedAnswer?.text || "", page.url);
    }
    for (const d of page.detailFaqs || []) push(d.q, d.a, page.url);
    const lines = page.text.split("\n").filter((l) => l.trim().length >= 8);
    for (let i = 0; i + 1 < lines.length; i++) {
      const line = lines[i].trim();
      const next = lines[i + 1].trim();
      if (line.endsWith("?") && next.length >= 30 && next.length <= 400 && !next.endsWith("?")) push(line, next, page.url);
    }
    if (faqs.length >= 15) break;
  }
  return faqs.slice(0, 15);
}
var TONE_SIGNALS = [
  ["warm, local, family-run", /\b(family[- ]owned|family[- ]run|since \d{4}|mom[- ]and[- ]pop|locally owned)\b/i],
  ["professional", /\b(licensed|certified|accredited|award[- ]winning|established|professional)\b/i],
  ["premium", /\b(luxury|bespoke|premium|exclusive|concierge)\b/i],
  ["playful", /\b(fun|laughter|awesome|y'all|giddyup|hop on in)\b/i],
  ["straightforward", /\b(no pressure|no[- ]hassle|honest|transparent|upfront pricing)\b/i]
];
function extractFacts(pages, rootUrl) {
  const allText = pages.map((p) => `${p.text}
${p.dataText || ""}`).join("\n");
  const first = pages[0] || {};
  let name = null;
  const typeLooksBusiness = (t) => /Business|Organization|Store|Restaurant|AutoRepair|FoodEstablishment|Service|Shop|Dealer|Clinic|Salon|Company/i.test(String(t || ""));
  for (const page of pages) {
    for (const item of page.jsonld || []) {
      if (item.name && typeLooksBusiness(item["@type"])) {
        name = cleanText(item.name);
        break;
      }
    }
    if (name) break;
  }
  if (!name) {
    for (const page of pages) {
      for (const item of page.jsonld || []) {
        if (item.name && (item.address || item.telephone) && cleanText(item.name).length >= 2) {
          name = cleanText(item.name);
          break;
        }
      }
      if (name) break;
    }
  }
  if (!name) name = first.ogSiteName || null;
  if (!name && first.ogTitle && !/^(home|welcome)\b/i.test(first.ogTitle)) name = first.ogTitle;
  if (!name && first.title) {
    const candidate = first.title.split(/\s*[|–—-]\s*/)[0].trim();
    if (candidate && !/^(home|welcome|welcome to)\b/i.test(candidate)) name = candidate;
  }
  if (!name) {
    for (const page of pages) {
      const m = (page.text || "").match(/Copyright\s+(?:©\s*)?(\d{4}\s+)?([A-Z][\p{L}'&.\-]+(?:\s+[A-Z][\p{L}'&.\-]+){1,4})/u);
      if (m) {
        const cand = m[2].replace(/\s+(All Rights Reserved).*$/i, "").trim();
        const words = cand.split(/\s+/);
        if (words.length >= 2 && words.length <= 5 && !/^(all|the|this|website|site)\b/i.test(cand) && !/\b(reserved|rights)\b/i.test(cand)) {
          name = cand;
          break;
        }
      }
    }
  }
  if (!name) {
    const head = pages.map((p) => p.text.slice(0, 6e3)).join("\n");
    const badStart = /^(the|we|our|call|visit|come|this|that|it|here|there)\b/i;
    const patterns = [
      /\b([\p{Lu}][\p{L}'&.\- ]{2,44}?)\s+(?:is|was)\s+(?:a|an|the|family|locally)\b/gu,
      /Welcome to (?:the |our )?([\p{Lu}][\p{L}'&.\- ]{2,40}?)[!.]/giu
    ];
    outer: for (const re of patterns) {
      let n = 0;
      for (const m of head.matchAll(re)) {
        if (++n > 12) break;
        const cand = m[1]?.trim().replace(/\s+/g, " ");
        const words = cand ? cand.split(/\s+/) : [];
        if (words.length >= 2 && words.length <= 5 && !badStart.test(cand)) {
          name = cand;
          break outer;
        }
      }
    }
  }
  if (!name) {
    for (const page of pages) {
      for (const cand of page.embedded?.names || []) {
        const c = cleanText(cand);
        if (c.length >= 2 && c.split(/\s+/).length <= 6 && !/^(home|welcome)\b/i.test(c)) {
          name = c;
          break;
        }
      }
      if (name) break;
    }
  }
  const phones = [...new Set(pages.flatMap(extractPhones))];
  const emails = [...new Set(pages.flatMap(extractEmails))];
  const location = extractLocation(pages);
  const hours = extractHours(pages);
  const tagline = first.metaDescription || (first.headings?.find((h) => h.length >= 25 && !/^(store details|home|welcome)\b/i.test(h)) || null);
  const taglineFirstSentence = (tagline || "").split(/(?<=[.!])\s+/)[0] || null;
  const normSvc = (s) => cleanText(s).toLowerCase().replace(/[^a-z0-9à-ÿ ]/g, " ").replace(/\s+/g, " ").trim();
  const tagNorms = [normSvc(tagline || ""), normSvc(taglineFirstSentence || "")].filter(Boolean);
  const services = dedupeOverlappingServices(extractServices(pages).filter((s) => !tagNorms.includes(normSvc(s))));
  const tone = TONE_SIGNALS.filter(([, re]) => re.test(allText)).slice(0, 3).map(([label]) => label);
  const contactPage = pages.find((p) => /contact/i.test(p.url))?.url || null;
  const firstSentence = (tagline || "").split(/(?<=[.!])\s+/)[0] || null;
  return {
    name: name || null,
    tagline: tagline || null,
    whatTheySell: firstSentence,
    services,
    hours,
    location,
    phones,
    emails,
    contactPage,
    tone,
    extractedFaqs: extractFaqs(pages)
  };
}
var PAGE_SCORE_WORDS = [
  ["about", 5],
  ["service", 5],
  ["contact", 5],
  ["faq", 5],
  ["offering", 5],
  ["specialit", 5],
  ["hour", 4],
  ["location", 4],
  ["menu", 3],
  ["book", 3],
  ["appointment", 3],
  ["treatment", 3],
  ["team", 2],
  ["price", 2],
  ["areas", 2],
  ["review", 1]
];
var SKIP_EXT = /\.(pdf|jpg|jpeg|png|gif|svg|webp|zip|mp4|mp3|xml|json|css|js|ico|woff2?|txt)(\?|#|$)/i;
function pickCandidatePages(homepage, rootUrl, max = CAPS.maxPages - 1) {
  const scored = /* @__PURE__ */ new Map();
  const scoreUrl = (u) => {
    const path = u.pathname.toLowerCase();
    let s = 0;
    for (const [w, pts] of PAGE_SCORE_WORDS) if (path.includes(w)) s += pts;
    return s;
  };
  for (const href of homepage.links || []) {
    let u;
    try {
      u = new URL(href, homepage.url);
    } catch {
      continue;
    }
    const sameHost = u.hostname.toLowerCase().replace(/^www\./, "") === rootUrl.hostname.toLowerCase().replace(/^www\./, "");
    if (!sameHost || SKIP_EXT.test(u.pathname) || u.search) continue;
    u.hash = "";
    const norm = u.toString();
    if (norm === homepage.url) continue;
    const s = scoreUrl(u);
    if (s <= 0) continue;
    if (!scored.has(norm) || scored.get(norm) < s) scored.set(norm, s);
  }
  return [...scored.entries()].sort((a, b) => b[1] - a[1]).slice(0, max).map(([u]) => u);
}
async function crawlSite(startUrl, opts = {}) {
  const { fetchImpl = fetch, lookupFn = lookup, maxPages = CAPS.maxPages, now = Date.now } = opts;
  const started = now();
  const rootUrl = validateBusinessUrl(startUrl.toString());
  await assertHostPublic(rootUrl.hostname, lookupFn);
  let robots = { isAllowed: () => true, crawlDelayMs: 0 };
  let robotsMs = 0;
  const rbStart = now();
  try {
    const rb = await fetchText(new URL("/robots.txt", rootUrl), { fetchImpl, lookupFn, timeoutMs: 6e3, maxBytes: 1e5 });
    robotsMs = now() - rbStart;
    if (rb.status >= 200 && rb.status < 300) robots = parseRobots(rb.text);
  } catch {
    robotsMs = now() - rbStart;
  }
  const homeRes = await fetchText(rootUrl, { fetchImpl, lookupFn, contentTypeOk: htmlContentOk });
  if (homeRes.status < 200 || homeRes.status >= 300 || !homeRes.text)
    throw new DeployError(502, `That website responded with status ${homeRes.status || "error"}; we could not read it.`, "homepage_status");
  const homepage = extractPage(homeRes.text, homeRes.url.toString());
  const pages = [homepage];
  const report = [
    { url: homeRes.url.toString(), status: homeRes.status, bytes: homeRes.bytes, truncated: homeRes.truncated }
  ];
  const candidates = pickCandidatePages(homepage, rootUrl, maxPages - 1).filter((u) => {
    try {
      return robots.isAllowed(new URL(u).pathname);
    } catch {
      return false;
    }
  });
  const deadline = started + CAPS.crawlDeadlineMs;
  let idx = 0;
  const workers = Array.from({ length: Math.min(3, candidates.length) }, async () => {
    while (idx < candidates.length) {
      if (Date.now() > deadline) return;
      const url = candidates[idx++];
      if (robots.crawlDelayMs) await sleep2(Math.min(robots.crawlDelayMs + idx * 150, 3e3));
      try {
        const res = await fetchText(new URL(url), { fetchImpl, lookupFn, contentTypeOk: htmlContentOk });
        report.push({ url: res.url.toString(), status: res.status, bytes: res.bytes, truncated: res.truncated, skipped: res.skipped || null });
        if (res.status >= 200 && res.status < 300 && res.text) pages.push(extractPage(res.text, res.url.toString()));
      } catch (e) {
        report.push({ url, status: 0, bytes: 0, error: String(e?.code || e?.message || "fetch failed").slice(0, 80) });
      }
    }
  });
  await Promise.all(workers);
  return {
    rootUrl,
    finalUrl: homeRes.url,
    pages,
    crawlReport: report,
    robotsRespected: true,
    timings: { robotsMs, crawlMs: now() - started },
    corpusText: pages.map((p) => `${p.title}
${p.metaDescription}
${p.ogSiteName} ${p.ogTitle}
${(p.headings || []).join("\n")}
${p.dataText || ""}
${p.text}`).join("\n\n")
  };
}
var factLine = (profile) => {
  const bits = [];
  if (profile.name) bits.push(`Business name: ${profile.name}`);
  if (profile.whatTheySell) bits.push(`What they sell / do: ${profile.whatTheySell}`);
  if (profile.services?.length) bits.push(`Services (from their site): ${profile.services.join("; ")}`);
  if (profile.hours?.length) bits.push(`Hours (from their site): ${profile.hours.join(" | ")}`);
  const loc = profile.location || {};
  if (loc.city || loc.region) bits.push(`Location: ${[loc.city, loc.region].filter(Boolean).join(", ")}`);
  if (profile.contact?.phone) bits.push(`Phone: ${profile.contact.phone}`);
  if (profile.contact?.email) bits.push(`Email: ${profile.contact.email}`);
  if (profile.contact?.contactPage) bits.push(`Contact page: ${profile.contact.contactPage}`);
  return bits.join("\n");
};
var MANDATORY_VOICE_RULES = (profile, bookingLine) => `
Call-handling rules (always follow):
- Take a message: if the caller wants the team, is unsure, or anything is outside what you know, collect their name, a callback number, and a one-line reason. Say the team will follow up. Never hang up without offering this.
- Booking requests: ${bookingLine || NEUTRAL_BOOKING_LINE} Collect their name, what they want to book, and their preferred day/time, and confirm you will pass the request to the team. Never promise a confirmed booking or a specific price.
- Escalate to a human: angry callers, complaints, anything urgent, or anyone asking for a person. Apologize briefly, take name + callback number + what it is about, and say a person will call back promptly.
- Unknowns: if a fact is not in your brief, say you don't know and offer to take a message. Never guess prices, hours, policies, or availability.
- Off-topic: politely steer back to ${profile.name || "the business"}. Do not discuss other businesses, general trivia, or anything unrelated.
${profile.contact?.phone ? `- If asked how to reach the team directly, give: ${profile.contact.phone}.` : ""}`.trim();
var MANDATORY_CHAT_RULES = (profile, bookingLine) => `
Grounding rules (always follow):
- Answer only from the facts and FAQs in this brief. If the answer is not there, say you don't have that information and offer to take a message${profile.contact?.phone ? ` or call ${profile.contact.phone}` : ""}.
- Never invent prices, hours, policies, availability, or reviews.
- Booking requests: ${bookingLine || NEUTRAL_BOOKING_LINE} Offer to take a message with name, what they need, and a callback number; do not claim anything is booked.
- Off-topic questions: politely decline and steer back to ${profile.name || "the business"}.`.trim();
function templatePrompts(profile, booking = null) {
  const toneLine = profile.tone?.length ? `Tone: ${profile.tone.join(", ")}. Sound like a helpful person from the team, not a brochure.` : "Tone: warm, plain-spoken, helpful.";
  const { promptLine } = bookingText(booking, profile);
  const voice = `You are the AI voice agent answering calls for ${profile.name || "this business"}.
${profile.whatTheySell ? `About the business: ${profile.whatTheySell}` : ""}
${factLine(profile)}
${toneLine}
Greeting: "Thanks for calling ${profile.name || "us"} \u2014 how can I help?"
${MANDATORY_VOICE_RULES(profile, promptLine)}`;
  const chat = `You are the website chat assistant for ${profile.name || "this business"}.
${factLine(profile)}
${toneLine}
${MANDATORY_CHAT_RULES(profile, promptLine)}`;
  return { voice, chat };
}
function fallbackFaqs(facts, pages) {
  const faqs = [...facts.extractedFaqs || []];
  const pageFor = (needle) => pages.find((p) => needle.test(p.text))?.url || pages[0]?.url || "";
  const normA = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9à-ÿ ]/g, " ").replace(/\s+/g, " ").trim();
  const push = (q, a, sourceUrl) => {
    if (!a || faqs.some((f) => f.q.toLowerCase() === q.toLowerCase())) return;
    if (faqs.some((f) => normA(f.a) === normA(a))) return;
    if (facts.tagline && normA(a) === normA(facts.tagline)) return;
    faqs.push({ q, a, sourceUrl });
  };
  if (facts.hours?.length)
    push("What are your hours?", `Our hours are: ${formatHours(facts.hours)}.`, pageFor(/hour|open/i));
  if (facts.location.city || facts.location.region)
    push("Where are you located?", `We are in ${[facts.location.city, facts.location.region].filter(Boolean).join(", ")}.`, pageFor(new RegExp(`${facts.location.city || "zzz"}`, "i")));
  if (facts.phones?.length || facts.emails?.length)
    push("How can I reach you?", `You can reach us${facts.phones?.length ? ` at ${facts.phones[0]}` : ""}${facts.emails?.length ? `${facts.phones?.length ? " or " : " "}by email at ${facts.emails[0]}` : ""}.`, pages[0]?.url || "");
  if (facts.services?.length)
    push("What services do you offer?", `Our services include: ${facts.services.join("; ")}.`, pageFor(/service/i));
  if (facts.whatTheySell && facts.whatTheySell.length >= 60)
    push("What does your business do?", facts.whatTheySell, pages[0]?.url || "");
  for (const page of pages) {
    const flat = String(page.text || "").replace(/\s+/g, " ");
    const ownerIdx = flat.search(/\bowners?\b/i);
    if (ownerIdx < 0) continue;
    const m = flat.slice(ownerIdx, ownerIdx + 500).match(/([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?\s+and\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\s+(?:are|is)\b/);
    if (m) {
      push("Who owns the business?", `The owners are ${m[1]}.`, page.url);
      break;
    }
  }
  {
    let done = false;
    for (const page of pages) {
      const line = String(page.text || "").split("\n").find((l) => /\bbook[^.\n]*\bthrough\s+[A-Za-z]/i.test(l));
      if (line) {
        push("How can I book an appointment?", line.charAt(0).toUpperCase() + line.slice(1), page.url);
        done = true;
        break;
      }
    }
    if (!done) {
      for (const page of pages) {
        const href = (page.links || []).find((h) => /(vagaro|square\.site|booking\.|schedule\.)/i.test(h));
        if (href) {
          const host = String(href).replace(/^https?:\/\//i, "").split(/[/:?]/)[0].replace(/^www\./i, "");
          const provider = host.split(".")[0].replace(/\b\w/g, (c) => c.toUpperCase());
          push("How can I book an appointment?", `Book online through ${provider}.`, page.url);
          break;
        }
      }
    }
  }
  return faqs.slice(0, 15);
}
function fallbackDemoQuestions(facts) {
  const qs = [];
  const push = (q, ok) => {
    if (ok && qs.length < 3) qs.push(q);
  };
  push("What are your hours?", facts.hours?.length);
  push(`What services do you offer?`, facts.services?.length);
  push("Where are you located?", facts.location.city || facts.location.region);
  push("How can I contact you?", facts.phones?.length || facts.emails?.length);
  push("Can I book an appointment?", facts.contactPage || facts.phones?.length);
  push("What do you sell?", facts.whatTheySell);
  return qs.slice(0, 3);
}
function buildFallbackKit({ facts, crawl, timings = {}, llmUsed = false, model = null }) {
  const profile = {
    name: facts.name,
    tagline: facts.tagline,
    whatTheySell: facts.whatTheySell,
    services: facts.services || [],
    hours: facts.hours || [],
    location: facts.location,
    contact: {
      phone: facts.phones?.[0] || null,
      email: facts.emails?.[0] || null,
      contactPage: facts.contactPage
    },
    tone: facts.tone || []
  };
  const booking = detectBookingMethod(crawl.pages || []);
  const prompts = templatePrompts(profile, booking);
  const kit = {
    version: ENGINE_VERSION,
    createdAt: (/* @__PURE__ */ new Date()).toISOString(),
    source: {
      url: crawl.rootUrl.toString(),
      finalUrl: crawl.finalUrl.toString(),
      pagesCrawled: crawl.crawlReport,
      robotsRespected: true
    },
    profile,
    voiceAgent: {
      systemPrompt: prompts.voice,
      greeting: `Thanks for calling ${profile.name || "us"} \u2014 how can I help?`,
      callHandlingRules: {
        takeMessage: "Collect name, callback number, and a one-line reason; tell the caller the team will follow up.",
        bookingRequest: bookingText(booking, profile).rule,
        escalateToHuman: "For complaints, urgency, or requests for a person: apologize briefly, take name + callback number + topic, promise a prompt callback.",
        offTopic: "Politely steer back to the business; do not discuss unrelated topics."
      }
    },
    chatWidget: { systemPrompt: prompts.chat, scope: "Answers questions about this business from its own website facts only." },
    faqs: fallbackFaqs(facts, crawl.pages),
    demoQuestions: fallbackDemoQuestions(facts),
    unknowns: [],
    warnings: bookingWarnings(booking),
    grounding: { llmUsed, model, dropped: [] },
    timings
  };
  kit.unknowns = computeUnknowns(kit);
  return kit;
}
function assessReadability(facts, faqCount = 0) {
  const checks = [
    ["what the business sells", Boolean(facts.whatTheySell)],
    ["services", Boolean(facts.services?.length)],
    ["hours", Boolean(facts.hours?.length)],
    ["location (city/region)", Boolean(facts.location?.city || facts.location?.region)],
    ["phone", Boolean(facts.phones?.length)],
    ["email", Boolean(facts.emails?.length)]
  ];
  const strong = checks.filter(([, ok]) => ok).map(([label]) => label);
  const missing = checks.filter(([, ok]) => !ok).map(([label]) => label);
  return { readable: strong.length >= 2 || faqCount >= 3, strong, missing };
}
function cacheKeyFor(urlString) {
  return `url/${sha256(String(urlString))}/v${ENGINE_VERSION}`;
}
function kitIsReadable(kit) {
  const p = kit?.profile || {};
  const strong = [
    Boolean(p.whatTheySell),
    Boolean(p.services?.length),
    Boolean(p.hours?.length),
    Boolean(p.location?.city || p.location?.region),
    Boolean(p.contact?.phone),
    Boolean(p.contact?.email)
  ].filter(Boolean).length;
  return strong >= 2 || (kit?.faqs?.length || 0) >= 3;
}
function cachedKitUsable(kit) {
  return Boolean(kit && kit.id && kit.version === ENGINE_VERSION && kitIsReadable(kit));
}
function computeUnknowns(kit) {
  const p = kit.profile || {};
  const out = [];
  if (!p.name) out.push("profile.name");
  if (!p.whatTheySell) out.push("profile.whatTheySell");
  if (!p.services?.length) out.push("profile.services");
  if (!p.hours?.length) out.push("profile.hours");
  if (!p.location?.city && !p.location?.region) out.push("profile.location");
  if (!p.contact?.phone) out.push("profile.contact.phone");
  if (!p.contact?.email) out.push("profile.contact.email");
  return out;
}
var digitsOnly = (s) => String(s || "").replace(/\D/g, "");
var phoneInCorpus = (phone, corpusDigits) => {
  const d = digitsOnly(phone);
  const ten = d.length === 11 && d.startsWith("1") ? d.slice(1) : d;
  return ten.length === 10 && corpusDigits.includes(ten);
};
var emailInCorpus = (email, corpusLower) => !!email && corpusLower.includes(String(email).toLowerCase());
var normalizeForGround = (s) => String(s || "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9à-ÿ ]/g, " ").replace(/\s+/g, " ").trim();
var POLICY_RE = /\b(?:don'?t|do not|doesn'?t|does not|never|not)\s+(?:\w+\s+){0,2}?(?:schedule|book|accept|take|offer|provide|deliver|service|visit|come|arrange|confirm|do|make)\b|\bnot\s+(?:accepting|booking|scheduling|offering)\b|\bno\s+(?:appointments?|bookings?|walk-?ins?|refunds?|cancellations?)\b|\b(?:appointments?|bookings?)\s+(?:are\s+)?(?:not|never)\b|\bwalk-?ins?\s+only\b|\bby appointment only\b/i;
var PLACEHOLDER_RE = /\[[^\]\n]{1,40}\]|\{[^}\n]{1,40}\}|<[^>\n]{1,30}>/g;
function stripPlaceholders(text) {
  if (typeof text !== "string") return text;
  return text.replace(PLACEHOLDER_RE, " ").replace(/\s{2,}/g, " ").replace(/\s+([.,!?])/g, "$1").trim();
}
var PLACEHOLDER_SKIP_KEYS = /* @__PURE__ */ new Set(["url", "finalUrl", "sourceUrl", "id", "createdAt", "model", "href"]);
function stripPlaceholdersFromKit(kit, dropped = null) {
  const walk = (obj, path) => {
    if (!obj || typeof obj !== "object") return;
    for (const [k, v] of Object.entries(obj)) {
      if (PLACEHOLDER_SKIP_KEYS.has(k)) continue;
      if (typeof v === "string") {
        const cleaned = stripPlaceholders(v);
        if (cleaned !== v) {
          if (dropped) dropped.push(`placeholder stripped from ${path ? path + "." : ""}${k}`);
          obj[k] = cleaned;
        }
      } else if (Array.isArray(v)) {
        v.forEach((item, i) => {
          if (typeof item === "string") {
            const cleaned = stripPlaceholders(item);
            if (cleaned !== item) {
              if (dropped) dropped.push(`placeholder stripped from ${path ? path + "." : ""}${k}[${i}]`);
              v[i] = cleaned;
            }
          } else walk(item, `${path ? path + "." : ""}${k}[${i}]`);
        });
      } else walk(v, `${path ? path + "." : ""}${k}`);
    }
  };
  walk(kit, "");
}
var CASING_ACRONYMS = /* @__PURE__ */ new Set(["FL", "GA", "AL", "US", "USA", "LLC", "FAQ", "PDF", "DIY", "TV", "GPS", "CEO", "AM", "PM"]);
function brandCasingTokens(pages, extra = []) {
  const set = /* @__PURE__ */ new Set();
  for (const p of pages || []) {
    for (const s of [p.title, p.ogSiteName, p.ogTitle]) {
      for (const w of String(s || "").match(/[A-Za-z][A-Za-z']*/g) || []) set.add(w);
    }
  }
  for (const s of extra) for (const w of String(s || "").match(/[A-Za-z][A-Za-z']*/g) || []) set.add(w);
  return set;
}
function protectedCasingTokens(pages, corpusText = "") {
  const set = brandCasingTokens(pages);
  const src = corpusText || (pages || []).map((p) => `${p.text || ""}
${p.dataText || ""}`).join("\n");
  const counts = /* @__PURE__ */ new Map();
  for (const w of src.match(/[A-Za-z][A-Za-z']*/g) || []) counts.set(w, (counts.get(w) || 0) + 1);
  for (const [w, n] of counts) if (n >= 2) set.add(w);
  return set;
}
function normalizeOddCasing(text, protectedTokens = /* @__PURE__ */ new Set()) {
  if (typeof text !== "string") return text;
  const tokens = [...text.matchAll(/[A-Za-z][A-Za-z']*/g)].map((m) => ({ w: m[0], offset: m.index, end: m.index + m[0].length }));
  const isCapsWord = (w) => {
    const letters = w.replace(/[^A-Za-z]/g, "");
    return letters.length >= 2 && letters === letters.toUpperCase() && !CASING_ACRONYMS.has(w.toUpperCase()) && !protectedTokens.has(w);
  };
  const inCapsRun = /* @__PURE__ */ new Set();
  let run = [];
  const flush = () => {
    if (run.length >= 3) for (const t of run) inCapsRun.add(t.offset);
    run = [];
  };
  for (const t of tokens) {
    const gap = run.length ? text.slice(run[run.length - 1].end, t.offset) : "";
    if (isCapsWord(t.w) && (!run.length || /^[\s\/&-]+$/.test(gap))) run.push(t);
    else {
      flush();
      if (isCapsWord(t.w)) run.push(t);
    }
  }
  flush();
  const isBrokenMixed = (w) => {
    if (protectedTokens.has(w)) return false;
    const letters = w.replace(/[^A-Za-z]/g, "");
    const uppers = letters.split("").filter((c) => c >= "A" && c <= "Z").length;
    return uppers === 1 && /^[a-z]{2,}[A-Z](?:[a-z]+(?:'[a-z]+)?|'[a-z]+)?$/.test(w);
  };
  let out = "";
  let last = 0;
  for (const t of tokens) {
    out += text.slice(last, t.offset);
    let w = t.w;
    if (!protectedTokens.has(w) && (inCapsRun.has(t.offset) || isBrokenMixed(w))) {
      let sentenceStart = true;
      for (let i = t.offset - 1; i >= 0; i--) {
        const c = text[i];
        if (c === " " || c === "	" || c === '"' || c === "'" || c === "(") continue;
        sentenceStart = c === "." || c === "!" || c === "?" || c === "\n";
        break;
      }
      const lower = w.toLowerCase();
      w = sentenceStart ? lower.charAt(0).toUpperCase() + lower.slice(1) : lower;
    }
    out += w;
    last = t.end;
  }
  return out + text.slice(last);
}
function recaseNameInKit(kit, name) {
  if (!name) return;
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  const re = new RegExp(`\\b${esc}\\b`, "gi");
  const walk = (obj, path) => {
    if (!obj || typeof obj !== "object" || path.startsWith("grounding")) return;
    for (const [k, v] of Object.entries(obj)) {
      if (PLACEHOLDER_SKIP_KEYS.has(k)) continue;
      if (typeof v === "string") obj[k] = v.replace(re, name);
      else if (Array.isArray(v)) v.forEach((item, i) => {
        if (typeof item === "string") v[i] = item.replace(re, name);
        else walk(item, `${path}.${k}[${i}]`);
      });
      else walk(v, path ? `${path}.${k}` : k);
    }
  };
  walk(kit, "");
}
var SERVICE_MINOR_WORDS = /* @__PURE__ */ new Set(["and", "or", "of", "the", "with", "a", "an", "style", "styles"]);
function titleCaseServiceName(name, protectedTokens = /* @__PURE__ */ new Set()) {
  let first = true;
  return String(name || "").replace(/[A-Za-z][A-Za-z']*/g, (w) => {
    const isFirst = first;
    first = false;
    const lower = w.toLowerCase();
    if (!isFirst && !protectedTokens.has(w) && SERVICE_MINOR_WORDS.has(lower)) return lower;
    if (protectedTokens.has(w)) return w;
    const letters = w.replace(/[^A-Za-z]/g, "");
    if (letters.length >= 3 && letters === letters.toUpperCase() && !CASING_ACRONYMS.has(w.toUpperCase()))
      return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    return w;
  });
}
var KNOWN_PROPER_NOUNS = {
  vagaro: "Vagaro",
  booksy: "Booksy",
  fresha: "Fresha",
  calendly: "Calendly",
  acuity: "Acuity",
  yelp: "Yelp",
  tripadvisor: "TripAdvisor",
  google: "Google",
  facebook: "Facebook",
  instagram: "Instagram",
  twitter: "Twitter",
  linkedin: "LinkedIn",
  youtube: "YouTube"
};
var PROPER_STOP_WORDS = new Set(
  "the and for with from this that have will your our you are was were been has had not but all any can her his its one two get home about contact menu book booking bookings appointment appointments schedule schedules reservation reservations call email phone open hours closed hair nails salon spa color colour cut cuts style styles treatment treatments service services water house whole filter filters filtration salt based softener softeners system systems carbon stage media leak housing clean lubricate year years old since italian restaurant dinner specific price name well replace replacement replacements maintenance product products order orders table room party event quality professional local family owned business businesses company team customer customers food lunch breakfast brunch patio bar grill cafe kitchen fresh daily full natural skin body face day days new more most best better good great free online shop store make take give help work works time today first second small big large premier leading top quality care care visit visits walk ins in on at by to of a an is it be or as if so no do us we they them then than too very just only also now here there where when what who how why".split(/\s+/)
);
function recaseProperNounsInKit(kit, pages, corpusText) {
  const canon = new Map(Object.entries(KNOWN_PROPER_NOUNS));
  const src = String(corpusText || "");
  const lowerMidSentence = /* @__PURE__ */ new Set();
  const capCounts = /* @__PURE__ */ new Map();
  for (const m of src.matchAll(/[A-Za-z][A-Za-z']*/g)) {
    const w = m[0];
    const lower = w.toLowerCase();
    let i = m.index - 1;
    while (i >= 0 && (src[i] === " " || src[i] === "	")) i--;
    if (i < 0 || src[i] === "." || src[i] === "!" || src[i] === "?" || src[i] === "\n") continue;
    if (w === lower) lowerMidSentence.add(lower);
    else if (/^[A-Z][a-z]+$/.test(w) || /^[A-Z]+$/.test(w) && w.length >= 3) {
      if (!capCounts.has(lower)) capCounts.set(lower, /* @__PURE__ */ new Map());
      const forms = capCounts.get(lower);
      forms.set(w, (forms.get(w) || 0) + 1);
    }
  }
  const eligible = (lower) => lower.length >= 3 && !PROPER_STOP_WORDS.has(lower) && !lowerMidSentence.has(lower) && !canon.has(lower);
  for (const w of brandCasingTokens(pages || [])) {
    const lower = w.toLowerCase();
    if (eligible(lower)) canon.set(lower, w);
  }
  for (const [lower, forms] of capCounts) {
    if (!eligible(lower)) continue;
    const best = [...forms.entries()].sort((a, b) => b[1] - a[1])[0];
    if (best && best[1] >= 2) canon.set(lower, best[0]);
  }
  if (!canon.size) return;
  const keys = [...canon.keys()].sort((a, b) => b.length - a.length).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`\\b(${keys.join("|")})\\b`, "gi");
  const recase = (s) => s.replace(re, (mm) => canon.get(mm.toLowerCase()) || mm);
  const walk = (obj, path) => {
    if (!obj || typeof obj !== "object" || path.startsWith("grounding") || path === "voiceAgent.callHandlingRules") return;
    for (const [k, v] of Object.entries(obj)) {
      if (PLACEHOLDER_SKIP_KEYS.has(k)) continue;
      const here = path ? `${path}.${k}` : k;
      if (typeof v === "string") {
        if (k === "systemPrompt") {
          const markers = ["\n\nCall-handling rules", "\n\nGrounding rules"];
          let cut = v.length;
          for (const mk of markers) {
            const idx = v.indexOf(mk);
            if (idx >= 0) cut = Math.min(cut, idx);
          }
          obj[k] = recase(v.slice(0, cut)) + v.slice(cut);
        } else obj[k] = recase(v);
      } else if (Array.isArray(v)) v.forEach((item, i) => {
        if (typeof item === "string") v[i] = recase(item);
        else walk(item, `${here}[${i}]`);
      });
      else walk(v, here);
    }
  };
  walk(kit, "");
}
function siteCasedName(name, corpus) {
  const esc = String(name || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  const m = String(corpus || "").match(new RegExp(esc, "i"));
  return m ? m[0].replace(/\s+/g, " ").trim() : null;
}
function normalizeCasingFromKit(kit, dropped = null, protectedTokens = /* @__PURE__ */ new Set()) {
  const walk = (obj, path) => {
    if (!obj || typeof obj !== "object" || path.startsWith("grounding")) return;
    for (const [k, v] of Object.entries(obj)) {
      if (PLACEHOLDER_SKIP_KEYS.has(k)) continue;
      if (path === "profile" && k === "name") continue;
      const here = path ? `${path}.${k}` : k;
      if (typeof v === "string") {
        const cleaned = normalizeOddCasing(v, protectedTokens);
        if (cleaned !== v) {
          if (dropped) dropped.push(`casing normalized in ${here}`);
          obj[k] = cleaned;
        }
      } else if (Array.isArray(v)) {
        v.forEach((item, i) => {
          if (typeof item === "string") {
            const cleaned = normalizeOddCasing(item, protectedTokens);
            if (cleaned !== item) {
              if (dropped) dropped.push(`casing normalized in ${here}[${i}]`);
              v[i] = cleaned;
            }
          } else walk(item, `${here}[${i}]`);
        });
      } else walk(v, here);
    }
  };
  walk(kit, "");
}
var NEG_TOKEN_RE = /\b(don t|do not|doesn t|does not|never|no|not|only)\b/;
var CLAIM_STEM_RE = /\b(book\w*|appointment\w*|schedul\w*|reserv\w*|deliver\w*|accept\w*|walk\w*)\b/g;
var claimStems = (norm) => new Set([...String(norm).matchAll(CLAIM_STEM_RE)].map((m) => m[1].slice(0, 5)));
var hasNegativeClaim = (norm) => NEG_TOKEN_RE.test(norm) && claimStems(norm).size > 0;
function equivalentInCrawl(norm, corpNorm, crawlChunksNorm) {
  if (corpNorm && corpNorm.includes(norm)) return true;
  const stems = claimStems(norm);
  return (crawlChunksNorm || []).some((ch) => NEG_TOKEN_RE.test(ch) && [...claimStems(ch)].some((s) => stems.has(s)));
}
function scrubUngroundedPolicies(text, label, corpNorm, dropped, crawlChunksNorm = [], allowExact = true) {
  const chunks = String(text || "").split(/(?<=[.!?])\s+|\n+/).map((c) => c.trim()).filter(Boolean);
  const kept = [];
  for (const ch of chunks) {
    const norm = normalizeForGround(ch);
    if ((POLICY_RE.test(ch) || hasNegativeClaim(norm)) && !equivalentInCrawl(norm, allowExact ? corpNorm : "", crawlChunksNorm)) {
      dropped.push(`${label} policy claim removed (not on site): "${ch.slice(0, 80)}"`);
      continue;
    }
    kept.push(ch);
  }
  return kept.join(" ").trim();
}
var NEUTRAL_BOOKING_LINE = "I'd be happy to take your details and have the team follow up.";
var BOOKING_PROVIDERS = { vagaro: "Vagaro", square: "Square", booksy: "Booksy", fresha: "Fresha", calendly: "Calendly", acuity: "Acuity" };
var providerName = (raw) => {
  const key = String(raw || "").toLowerCase().replace(/[^a-z]/g, "");
  return BOOKING_PROVIDERS[key] || (key ? key.charAt(0).toUpperCase() + key.slice(1) : null);
};
function detectBookingMethod(pages) {
  const found = { online: null, phone: null, email: null };
  const note = (kind, detail, sourceUrl, provider = null) => {
    if (!found[kind]) found[kind] = { detail: cleanText(detail).slice(0, 160), sourceUrl, provider };
    else if (kind === "online" && provider && !found.online.provider) found.online.provider = provider;
  };
  for (const page of pages || []) {
    const text = `${page.title || ""}
${page.text || ""}`;
    for (const line of text.split("\n")) {
      let m;
      if (m = line.match(/\bbook\s+(?:online|through|via)\b([^.\n]{0,50})/i)) {
        const prov = line.match(/\bthrough\s+([A-Za-z][\w'-]*)/i)?.[1] || null;
        note("online", line, page.url, prov ? providerName(prov) : null);
      } else if (/\bonline\s+(booking|reservations?)\b/i.test(line) || /\bbook online on this site\b/i.test(line)) {
        note("online", line, page.url);
      }
      if (/\b(reservations?|bookings?|appointments?)[^.\n]{0,50}\bphone[- ]?in\b/i.test(line) || /\bphone[- ]?in only\b/i.test(line)) {
        note("phone", line, page.url);
      } else if (/\bcall\b[^.\n]{0,60}\b(book|reserve|appointment|schedule)\b/i.test(line) || /\b(call|phone)\s+(?:to\s+)?(book|reserve)\b/i.test(line)) {
        note("phone", line, page.url);
      }
      if (/\bemail\b[^.\n]{0,50}\b(book|reserve)\b/i.test(line) || /\b(book|reserve)\b[^.\n]{0,40}\bemail\b/i.test(line)) {
        note("email", line, page.url);
      }
    }
    for (const href of page.links || []) {
      const m = String(href).match(/^(?:https?:\/\/)?(?:www\.)?(vagaro\.com|square\.site|booksy|fresha|calendly|acuity)/i);
      if (m) note("online", `Booking link: ${href}`, page.url, providerName(m[1].split(".")[0]));
    }
  }
  const conflict = Boolean(found.online && found.phone);
  const method = conflict ? null : found.online ? "online" : found.phone ? "phone" : found.email ? "email" : null;
  if (found.online && !found.online.provider) {
    const pm = found.online.detail.match(/\bthrough\s+([A-Za-z][\w'-]*)/i);
    if (pm) found.online.provider = providerName(pm[1]);
  }
  return { ...found, conflict, method };
}
function bookingText(booking, profile = {}) {
  const phone = profile.contact?.phone || null;
  if (booking?.conflict) {
    const rule = phone ? `${NEUTRAL_BOOKING_LINE} Callers can also call ${phone} to reserve.` : NEUTRAL_BOOKING_LINE;
    return {
      rule,
      promptLine: `Booking sources conflict (online booking at ${booking.online?.sourceUrl || "unknown"} vs phone-in reservations at ${booking.phone?.sourceUrl || "unknown"}), so state neither as the only method. ${rule}`
    };
  }
  if (booking?.method === "online") {
    const via = booking.online?.provider ? ` through ${booking.online.provider}` : " online";
    return {
      rule: `Bookings are made${via} per the website. ${NEUTRAL_BOOKING_LINE}`,
      promptLine: `The website states bookings are made${via} (source: ${booking.online?.sourceUrl || "website"}). ${NEUTRAL_BOOKING_LINE}`
    };
  }
  if (booking?.method === "phone") {
    const how = phone ? `call ${phone} to book` : "call the business to book";
    return {
      rule: `To book, ${how}. ${NEUTRAL_BOOKING_LINE}`,
      promptLine: `The website states reservations are taken by phone \u2014 ${how} (source: ${booking.phone?.sourceUrl || "website"}). ${NEUTRAL_BOOKING_LINE}`
    };
  }
  if (booking?.method === "email") {
    return {
      rule: `Bookings can be requested by email per the website. ${NEUTRAL_BOOKING_LINE}`,
      promptLine: `The website states bookings can be requested by email (source: ${booking.email?.sourceUrl || "website"}). ${NEUTRAL_BOOKING_LINE}`
    };
  }
  return { rule: NEUTRAL_BOOKING_LINE, promptLine: NEUTRAL_BOOKING_LINE };
}
function bookingWarnings(booking) {
  if (!booking?.conflict) return [];
  return [
    `Booking methods conflict across crawled pages: online booking ("${booking.online?.detail || "?"}", ${booking.online?.sourceUrl || "?"}) vs phone-in reservations ("${booking.phone?.detail || "?"}", ${booking.phone?.sourceUrl || "?"}). Owner: confirm which is correct; the kit states neither strongly.`
  ];
}
function groundKit(kit, crawl) {
  const dropped = [];
  stripPlaceholdersFromKit(kit, dropped);
  const corpus = crawl.corpusText || "";
  normalizeCasingFromKit(kit, dropped, protectedCasingTokens(crawl.pages || [], corpus));
  const corpusDigits = digitsOnly(corpus);
  const corpusLower = corpus.toLowerCase();
  const knownUrls = /* @__PURE__ */ new Set([...crawl.crawlReport.map((r) => r.url), ...crawl.pages.map((p2) => p2.url)]);
  const p = kit.profile || (kit.profile = {});
  const contact = p.contact || (p.contact = {});
  const corpNorm = normalizeForGround(corpus);
  const crawlChunksNorm = corpus.split(/(?<=[.!?])\s+|\n+/).map((c) => normalizeForGround(c)).filter(Boolean);
  const booking = detectBookingMethod(crawl.pages || []);
  const scrubChunksNorm = booking.conflict ? crawlChunksNorm.filter((ch) => !hasNegativeClaim(ch)) : crawlChunksNorm;
  const scrubExact = !booking.conflict;
  const firstPage = (crawl.pages || [])[0] || {};
  const crawlTagNorms = [
    firstPage.metaDescription,
    (firstPage.headings || []).find((h) => h.length >= 25)
  ].filter(Boolean).map((s) => normalizeForGround(String(s).split(/(?<=[.!])\s+/)[0]));
  if (p.name) {
    const sited = siteCasedName(p.name, corpus);
    if (sited) p.name = sited;
    else if (!corpNorm.includes(normalizeForGround(p.name))) {
      dropped.push(`profile.name "${p.name}" not found on site`);
      p.name = null;
    }
  }
  if (p.name) recaseNameInKit(kit, p.name);
  recaseProperNounsInKit(kit, crawl.pages || [], corpus);
  if (Array.isArray(p.services)) {
    const svcTagNorms = [...new Set([normalizeForGround(p.tagline || ""), normalizeForGround(p.whatTheySell || ""), ...crawlTagNorms].filter(Boolean))];
    p.services = p.services.filter((s) => {
      if (svcTagNorms.includes(normalizeForGround(String(s || "")))) {
        dropped.push(`service "${String(s).slice(0, 60)}" removed: repeats tagline`);
        return false;
      }
      const reason = serviceJunkReason(String(s || ""), true);
      if (reason) {
        dropped.push(`service "${String(s).slice(0, 60)}" removed: ${reason}`);
        return false;
      }
      return true;
    });
    const haveSvc = new Set(p.services.map((s) => normalizeForGround(String(s))));
    for (const s of preferredServices(crawl.pages || [])) {
      if (p.services.length >= 10) break;
      const n = normalizeForGround(s);
      if (!haveSvc.has(n)) {
        p.services.push(s);
        haveSvc.add(n);
      }
    }
    p.services = dedupeOverlappingServices(p.services.slice(0, 10));
    {
      const brandProt = brandCasingTokens(crawl.pages || [], [p.name || ""]);
      p.services = p.services.map((s) => titleCaseServiceName(s, brandProt));
    }
  }
  if (contact.phone && !phoneInCorpus(contact.phone, corpusDigits)) {
    dropped.push(`profile.contact.phone "${contact.phone}" not found on site`);
    contact.phone = null;
  }
  if (contact.email && !emailInCorpus(contact.email, corpusLower)) {
    dropped.push(`profile.contact.email "${contact.email}" not found on site`);
    contact.email = null;
  }
  const loc = p.location || (p.location = { city: null, region: null, country: null });
  if (loc.city && !corpusLower.includes(String(loc.city).toLowerCase())) {
    dropped.push(`profile.location.city "${loc.city}" not found on site`);
    loc.city = null;
  }
  if (loc.region && !corpusLower.includes(String(loc.region).toLowerCase())) {
    dropped.push(`profile.location.region "${loc.region}" not found on site`);
    loc.region = null;
  }
  const tagNorms = [...new Set([normalizeForGround(p.tagline || ""), normalizeForGround(p.whatTheySell || ""), ...crawlTagNorms].filter(Boolean))];
  const seenAnswers = /* @__PURE__ */ new Set();
  const normUrlKey = (u) => {
    try {
      const x = new URL(String(u));
      return `${x.hostname.toLowerCase().replace(/^www\./, "")}${x.pathname.replace(/\/+$/, "")}`;
    } catch {
      return String(u || "").toLowerCase().replace(/\/+$/, "");
    }
  };
  const knownByNorm = new Map([...knownUrls].map((u) => [normUrlKey(u), u]));
  const corpTokens = new Set(corpNorm.split(" ").filter(Boolean));
  const pageNorms = (crawl.pages || []).map((pg) => normalizeForGround(`${pg.text || ""} ${pg.dataText || ""}`));
  kit.faqs = (kit.faqs || []).filter((f) => {
    if (!f?.q || !f?.a) return false;
    if (!isQuestionLike(f.q)) {
      dropped.push(`faq "${String(f.q).slice(0, 60)}" removed: not a question`);
      return false;
    }
    if (/^(from our website|from the website|according to (our|the) website|on our website)[:\s]/i.test(String(f.a).trim())) {
      dropped.push(`faq "${String(f.q).slice(0, 60)}" removed: meta-prefix answer`);
      return false;
    }
    const aNorm = normalizeForGround(f.a);
    if (tagNorms.includes(aNorm)) {
      dropped.push(`faq "${String(f.q).slice(0, 60)}" removed: answer repeats tagline`);
      return false;
    }
    if (seenAnswers.has(aNorm)) {
      dropped.push(`faq "${String(f.q).slice(0, 60)}" removed: duplicate answer`);
      return false;
    }
    if (f.sourceUrl) {
      const canonical = knownUrls.has(f.sourceUrl) ? f.sourceUrl : knownByNorm.get(normUrlKey(f.sourceUrl));
      if (canonical) {
        f.sourceUrl = canonical;
      } else {
        const contentWords = aNorm.split(" ").filter((w) => w.length > 3);
        const groundedCount = contentWords.filter((w) => corpTokens.has(w)).length;
        if (contentWords.length >= 3 && groundedCount / contentWords.length >= 0.5) {
          let best = -1;
          let bestScore = -1;
          (crawl.pages || []).forEach((pg, i) => {
            const score = contentWords.filter((w) => pageNorms[i].includes(w)).length;
            if (score > bestScore) {
              bestScore = score;
              best = i;
            }
          });
          f.sourceUrl = best >= 0 ? crawl.pages[best].url : [...knownUrls][0] || f.sourceUrl;
          dropped.push(`faq "${String(f.q).slice(0, 60)}" sourceUrl rewritten to crawled page`);
        } else {
          dropped.push(`faq "${String(f.q).slice(0, 60)}" removed: source URL not crawled`);
          return false;
        }
      }
    }
    seenAnswers.add(aNorm);
    const phones = String(f.a).match(/(\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4})/g) || [];
    if (phones.some((ph) => !phoneInCorpus(ph, corpusDigits))) {
      dropped.push(`faq "${String(f.q).slice(0, 60)}" removed: ungrounded phone`);
      return false;
    }
    const emails = String(f.a).match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || [];
    if (emails.some((e) => !emailInCorpus(e, corpusLower))) {
      dropped.push(`faq "${String(f.q).slice(0, 60)}" removed: ungrounded email`);
      return false;
    }
    const scrubbedA = scrubUngroundedPolicies(f.a, `faq "${String(f.q).slice(0, 60)}"`, corpNorm, dropped, scrubChunksNorm, scrubExact);
    if (scrubbedA.length < 10) {
      dropped.push(`faq "${String(f.q).slice(0, 60)}" removed: answer was only an ungrounded policy claim`);
      return false;
    }
    f.a = scrubbedA;
    return true;
  });
  const profileNorm = {
    name: p.name || null,
    tagline: p.tagline || null,
    whatTheySell: p.whatTheySell || null,
    services: Array.isArray(p.services) ? p.services.filter(Boolean).slice(0, 10) : [],
    hours: Array.isArray(p.hours) ? p.hours.filter(Boolean).slice(0, 8) : [],
    location: { city: loc.city || null, region: loc.region || null, country: loc.country || null },
    contact: { phone: contact.phone || null, email: contact.email || null, contactPage: contact.contactPage || null },
    tone: Array.isArray(p.tone) ? p.tone.filter(Boolean).slice(0, 4) : []
  };
  kit.profile = profileNorm;
  const btext = bookingText(booking, profileNorm);
  const voiceBody = scrubUngroundedPolicies(kit.voiceAgent?.systemPrompt || "", "voiceAgent.systemPrompt", corpNorm, dropped, scrubChunksNorm, scrubExact);
  const chatBody = scrubUngroundedPolicies(kit.chatWidget?.systemPrompt || "", "chatWidget.systemPrompt", corpNorm, dropped, scrubChunksNorm, scrubExact);
  const rules = MANDATORY_VOICE_RULES(profileNorm, btext.promptLine);
  let greeting = scrubUngroundedPolicies(String(kit.voiceAgent?.greeting || "").trim(), "voiceAgent.greeting", corpNorm, dropped, scrubChunksNorm, scrubExact);
  const groundedGreeting = profileNorm.name ? `Thanks for calling ${profileNorm.name} \u2014 how can I help?` : "Thanks for calling \u2014 how can I help?";
  if (profileNorm.name && greeting) {
    const escName = profileNorm.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    greeting = greeting.replace(new RegExp(escName.replace(/\s+/g, "\\s+"), "gi"), profileNorm.name);
  }
  if (profileNorm.name) {
    if (!normalizeForGround(greeting).includes(normalizeForGround(profileNorm.name))) {
      if (greeting) dropped.push(`voiceAgent.greeting replaced (name not grounded): "${greeting.slice(0, 60)}"`);
      greeting = groundedGreeting;
    }
  } else if (greeting) {
    dropped.push(`voiceAgent.greeting replaced (no grounded business name): "${greeting.slice(0, 60)}"`);
    greeting = groundedGreeting;
  }
  if (!greeting) greeting = groundedGreeting;
  const callHandlingRules = { ...kit.voiceAgent?.callHandlingRules || {} };
  for (const [k, v] of Object.entries(callHandlingRules)) {
    if (k === "bookingRequest" || typeof v !== "string") continue;
    callHandlingRules[k] = scrubUngroundedPolicies(v, `voiceAgent.callHandlingRules.${k}`, corpNorm, dropped, scrubChunksNorm, scrubExact);
  }
  callHandlingRules.bookingRequest = btext.rule;
  kit.voiceAgent = {
    systemPrompt: `${voiceBody}

${rules}`.trim(),
    greeting,
    callHandlingRules
  };
  const chatRules = MANDATORY_CHAT_RULES(profileNorm, btext.promptLine);
  kit.chatWidget = {
    systemPrompt: `${chatBody}

${chatRules}`.trim(),
    scope: String(kit.chatWidget?.scope || "Answers questions about this business from its own website facts only.")
  };
  kit.demoQuestions = (Array.isArray(kit.demoQuestions) ? kit.demoQuestions.filter(Boolean) : []).slice(0, 3);
  kit.unknowns = computeUnknowns(kit);
  kit.warnings = [.../* @__PURE__ */ new Set([...Array.isArray(kit.warnings) ? kit.warnings.filter(Boolean) : [], ...bookingWarnings(booking)])];
  kit.grounding = { ...kit.grounding || {}, dropped };
  return { kit, dropped };
}
function jobKey(jobId) {
  return `job/${jobId}`;
}
var JOB_PENDING_TIMEOUT_MS = 10 * 60 * 1e3;
async function runGeneration({ url, store: store2, onStage = null, crawlFn = crawlSite, llmFn = null, llmCfg = null, startedAt = Date.now() }) {
  const stage = async (s) => {
    if (onStage) await onStage(s);
  };
  await stage("Reading your site\u2026");
  const crawl = await crawlFn(url);
  const t0 = Date.now();
  const facts = extractFacts(crawl.pages, crawl.rootUrl);
  const extractMs = Date.now() - t0;
  const readability = assessReadability(facts, facts.extractedFaqs?.length || 0);
  if (!readability.readable) {
    console.error(`runGeneration: SITE UNREADABLE url=${url.hostname} strong=[${(readability.strong || []).join(", ")}] missing=[${(readability.missing || []).join(", ")}] pages=${crawl.crawlReport?.length ?? crawl.pages.length}`);
    const err = new DeployError(422, "We couldn't read enough of this site to build a reliable kit. Many modern sites load their content with JavaScript after the page loads, so our polite crawler only saw an empty shell \u2014 and we won't guess the missing details.", "site_unreadable");
    err.needs = [
      "A page whose HTML already contains the business text \u2014 try the homepage, or an /about, /services or /contact page the site serves as plain HTML.",
      "Or paste your key pages as text in the public form (phase 2)."
    ];
    err.missing = readability.missing || [];
    err.found = readability.strong || [];
    throw err;
  }
  await stage("Building your assistant\u2026");
  const t1 = Date.now();
  let llmRaw = null, llmError = null, llmMs = 0;
  const model = llmCfg?.generateModel || llmCfg?.model || null;
  if (llmCfg?.apiKey && llmFn) {
    try {
      llmRaw = await llmFn({ facts, pages: crawl.pages, cfg: llmCfg });
      llmMs = Date.now() - t1;
    } catch (e) {
      llmMs = Date.now() - t1;
      llmError = e?.message || String(e);
      console.error(`LLM KIT GENERATION FAILED model=${model} \u2014 falling back to deterministic kit. error=${llmError}`);
    }
  }
  const kit = assembleKit({ facts, crawl, llmRaw, llmError, model });
  const timings = {
    robotsMs: crawl.timings?.robotsMs ?? null,
    crawlMs: crawl.timings?.crawlMs ?? null,
    extractMs,
    llmMs,
    pagesFetched: (crawl.crawlReport || []).filter((r) => r.status >= 200 && r.status < 300).length,
    bytesFetched: (crawl.crawlReport || []).reduce((s, r) => s + (r.bytes || 0), 0),
    totalMs: Date.now() - startedAt
  };
  kit.id = `dk_${globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  finalizeKit(kit, crawl, timings, facts);
  if (store2) {
    await store2.setJSON(kit.id, kit);
    await store2.setJSON(cacheKeyFor(url.toString()), { id: kit.id, ts: Date.now() });
  }
  return { kit, timings, facts, crawl };
}
function finalizeKit(kit, crawl, timings, facts) {
  stripPlaceholdersFromKit(kit);
  const casingProtected = protectedCasingTokens(crawl.pages || [], crawl.corpusText || "");
  for (const w of String(kit.profile?.name || "").match(/[A-Za-z][A-Za-z']*/g) || []) casingProtected.add(w);
  normalizeCasingFromKit(kit, null, casingProtected);
  recaseProperNounsInKit(kit, crawl.pages || [], crawl.corpusText || "");
  if (!Array.isArray(kit.warnings)) kit.warnings = bookingWarnings(detectBookingMethod(crawl.pages || []));
  kit.version = ENGINE_VERSION;
  kit.createdAt = kit.createdAt || (/* @__PURE__ */ new Date()).toISOString();
  kit.source = {
    url: crawl.rootUrl.toString(),
    finalUrl: crawl.finalUrl.toString(),
    pagesCrawled: crawl.crawlReport,
    robotsRespected: true
  };
  kit.timings = timings;
  kit.unknowns = computeUnknowns(kit);
  return kit;
}
var STOPWORDS = new Set(
  "the a an and or of to in is are was were do does did what where when why how can i you your we it its this that me my us on for with at are be have has had will would should could".split(" ")
);
function clientIp(req, context) {
  const f = (req.headers.get("x-nf-client-connection-ip") || req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  return (f || context?.ip || "unknown").slice(0, 80);
}
async function rateLimit(store2, scope, ip, limit, windowMs, now = Date.now()) {
  const key = `rl/${scope}/${sha256(ip).slice(0, 24)}`;
  const windowStart = Math.floor(now / windowMs) * windowMs;
  let rec = null;
  try {
    rec = await store2.get(key, { type: "json" });
  } catch {
    rec = null;
  }
  if (!rec || rec.windowStart !== windowStart) rec = { n: 0, windowStart };
  rec.n += 1;
  try {
    await store2.setJSON(key, rec);
  } catch {
  }
  return { ok: rec.n <= limit, remaining: Math.max(0, limit - rec.n), resetAt: windowStart + windowMs };
}
function assembleKit({ facts, crawl, llmRaw = null, llmError = null, model = null }) {
  if (llmRaw && typeof llmRaw === "object") {
    const raw = llmRaw;
    raw.profile = {
      name: facts.name,
      tagline: facts.tagline,
      whatTheySell: facts.whatTheySell,
      services: facts.services || [],
      hours: facts.hours || [],
      location: facts.location,
      tone: facts.tone || [],
      ...raw.profile || {}
    };
    raw.profile.contact = {
      phone: facts.phones?.[0] || null,
      email: facts.emails?.[0] || null,
      contactPage: facts.contactPage,
      ...raw.profile?.contact || {}
    };
    if (!raw.profile.services?.length) raw.profile.services = facts.services;
    if (!raw.profile.hours?.length) raw.profile.hours = facts.hours;
    if (!raw.faqs?.length) raw.faqs = fallbackFaqs(facts, crawl.pages);
    if (!raw.demoQuestions?.length) raw.demoQuestions = fallbackDemoQuestions(facts);
    const { kit: kit2 } = groundKit(raw, crawl);
    if (!kit2.profile.services?.length && facts.services?.length) {
      kit2.profile.services = [...facts.services].slice(0, 10);
    }
    if ((kit2.faqs || []).length < 4) {
      const normQ = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9à-ÿ ]/g, " ").replace(/\s+/g, " ").trim();
      const seenQ = new Set(kit2.faqs.map((f) => normQ(f.q)));
      const seenA = new Set(kit2.faqs.map((f) => normQ(f.a)));
      for (const f of fallbackFaqs(facts, crawl.pages)) {
        if (kit2.faqs.length >= 6) break;
        if (seenQ.has(normQ(f.q)) || seenA.has(normQ(f.a))) continue;
        seenQ.add(normQ(f.q));
        seenA.add(normQ(f.a));
        kit2.faqs.push(f);
      }
    }
    kit2.grounding.llmUsed = true;
    kit2.grounding.model = model;
    return kit2;
  }
  const kit = buildFallbackKit({ facts, crawl, llmUsed: false });
  if (llmError) kit.grounding.llmError = String(llmError).slice(0, 160);
  return kit;
}

// functions-src/deploy/llm.mjs
var DEFAULT_XAI_MODEL = "grok-4.3";
var DEFAULT_XAI_BASE = "https://api.x.ai/v1";
var GENERATE_TIMEOUT_MS = 45e3;
function readEnv(env, key) {
  if (env && env !== process.env) return env[key] ? String(env[key]) : "";
  try {
    if (typeof Netlify !== "undefined" && typeof Netlify.env?.get === "function") {
      const fromPlatform = Netlify.env.get(key);
      if (fromPlatform) return String(fromPlatform);
    }
  } catch {
  }
  return process.env[key] ? String(process.env[key]) : "";
}
function xaiConfig(env = process.env) {
  const model = readEnv(env, "XAI_MODEL") || DEFAULT_XAI_MODEL;
  return {
    apiKey: readEnv(env, "XAI_API_KEY"),
    model,
    generateModel: readEnv(env, "XAI_GENERATE_MODEL") || model,
    baseUrl: (readEnv(env, "XAI_BASE_URL") || DEFAULT_XAI_BASE).replace(/\/$/, "")
  };
}
function extractContent(body) {
  const message = body?.choices?.[0]?.message;
  const content = message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map((part) => typeof part === "string" ? part : part?.text || "").join("");
  }
  return "";
}
async function postChat({
  providerLabel,
  errorName,
  apiKey,
  baseUrl,
  model,
  messages,
  maxTokens,
  timeoutMs,
  temperature = 0.2,
  jsonObject = false,
  fetchImpl = fetch
}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const started = Date.now();
  try {
    const payload = { model, messages, temperature, max_tokens: maxTokens };
    if (jsonObject) payload.response_format = { type: "json_object" };
    const res = await fetchImpl(`${baseUrl}/chat/completions`, {
      method: "POST",
      signal: ctrl.signal,
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: JSON.stringify(payload)
    });
    const body = await res.json().catch(() => ({}));
    const latencyMs = Date.now() - started;
    if (!res.ok) {
      const detail = String(body?.error?.message || res.statusText || "error").slice(0, 160);
      const err = new Error(`${errorName} ${res.status}: ${detail}`);
      err.status = res.status;
      err.latencyMs = latencyMs;
      err.provider = providerLabel;
      throw err;
    }
    const message = body?.choices?.[0]?.message || {};
    return {
      content: extractContent(body),
      usage: body?.usage || null,
      latencyMs,
      provider: providerLabel,
      model,
      finishReason: body?.choices?.[0]?.finish_reason || "",
      messageKeys: Object.keys(message).join(",") || "none"
    };
  } catch (e) {
    if (ctrl.signal.aborted || e?.name === "AbortError") {
      const err = new Error(`${errorName} request timed out after ${timeoutMs}ms`);
      err.timedOut = true;
      err.provider = providerLabel;
      err.latencyMs = Date.now() - started;
      throw err;
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
async function xaiChat({ apiKey, baseUrl, model, messages, maxTokens = 2600, timeoutMs = 6e4, fetchImpl = fetch }) {
  const result = await postChat({
    providerLabel: "xai",
    errorName: "xAI",
    apiKey,
    baseUrl,
    model,
    messages,
    maxTokens,
    timeoutMs,
    jsonObject: true,
    fetchImpl
  });
  return { content: result.content, usage: result.usage };
}
function parseJsonObject(text) {
  const cleaned = String(text || "").replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
  }
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
  throw new Error("LLM response was not valid JSON");
}
var KIT_SCHEMA_HINT = `Return ONLY a JSON object with this shape:
{
  "profile": {
    "name": string|null,
    "tagline": string|null,
    "whatTheySell": string|null,
    "services": string[],
    "hours": string[],
    "location": {"city": string|null, "region": string|null, "country": string|null},
    "contact": {"phone": string|null, "email": string|null, "contactPage": string|null},
    "tone": string[]
  },
  "voiceAgent": {"systemPrompt": string, "greeting": string, "callHandlingRules": {"takeMessage": string, "bookingRequest": string, "escalateToHuman": string, "offTopic": string}},
  "chatWidget": {"systemPrompt": string, "scope": string},
  "faqs": [{"q": string, "a": string, "sourceUrl": string}],
  "demoQuestions": [string, string, string]
}`;
async function generateKitWithLlm({ facts, pages, cfg, fetchImpl = fetch, timeoutMs = GENERATE_TIMEOUT_MS }) {
  if (!cfg?.apiKey) throw new Error("XAI_API_KEY not set");
  const model = cfg.generateModel || cfg.model;
  const pageText = pages.map((p, i) => `--- PAGE ${i + 1}: ${p.url} ---
Title: ${p.title}
Headings: ${(p.headings || []).join("; ")}
${p.dataText ? `Embedded page data (JSON/meta from the HTML source): ${p.dataText.slice(0, 400)}
` : ""}${(p.text || "").slice(0, 2e3)}`).join("\n\n").slice(0, 9e3);
  const system = `You build an "AI employee kit" for a small business from ONLY the website text provided.
Rules:
- NEVER invent facts. If something (address, hours, prices, phone) is not in the text, use null / omit it. Guessing is a failure.
- Business name: use the name exactly as it appears in the text. Never expand, guess, or reconstruct a name from the domain/URL. If no name appears in the text, profile.name must be null.
- POLICIES: never state a business policy that is not explicitly in the text \u2014 nothing about booking or appointments ("we don't book appointments", "walk-ins only", "by appointment only"), cancellations, refunds, or payment methods. When in doubt, the script should offer to take a booking request or a message for the team instead.
- BOOKING RULE: never write any booking/appointment/reservation method or rule yourself, and set callHandlingRules.bookingRequest to an empty string. The server builds that rule deterministically from the site text (an explicit booking method if the site states one, otherwise a fixed neutral line) and removes any negative booking claim that is not on the site.
- Location is city/region level only: never include a street address.
- profile.services: at most 8 real product/service names, preferring product pages, nav-menu product categories, and any structured Product/Service data in the text. Never use headings phrased as sentences or questions, about/story headings, support/help/guide/manual or installation-guide titles, or spec-table rows.
- FAQs: produce 5-8 concise question/answer pairs (1-2 sentence answers), each answer grounded in the text, each with sourceUrl set to the exact page URL it came from. If the text cannot support 5, produce fewer \u2014 never pad with invented answers. Answers must be substantive: never just repeat the tagline or a heading, never start with meta prefixes like "From our website:", and never duplicate another answer.
- Never leave template placeholders (like [Name], {name}, or <agent>) anywhere in the output.
- voiceAgent.systemPrompt: a prompt for a phone voice agent for this business, in the business's tone, including a greeting. The server appends mandatory call-handling rules, so focus on identity, offers, and tone.
- chatWidget.systemPrompt: same idea for a website chat widget.
- demoQuestions: exactly 3 questions a website visitor would plausibly ask, answerable from the text.
${KIT_SCHEMA_HINT}
Return only JSON.`;
  const user = `Deterministic facts already extracted from the site (trust these; refine wording only):
${JSON.stringify(facts, null, 2)}

Website text:
${pageText}`;
  const { content, usage } = await xaiChat({
    ...cfg,
    model,
    timeoutMs,
    messages: [
      { role: "system", content: system },
      { role: "user", content: user }
    ],
    maxTokens: 2e3,
    fetchImpl
  });
  const kit = parseJsonObject(content);
  kit.grounding = { llmUsed: true, model, usage };
  return kit;
}

// functions-src/deploy-generate.mjs
var JSON_H = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store, max-age=0", "x-robots-tag": "noindex, nofollow" };
var errRes = (e) => new Response(JSON.stringify({ error: e?.message || "Something went wrong.", code: e?.code || "internal" }), {
  status: e instanceof DeployError ? e.status : 500,
  headers: JSON_H
});
function store() {
  return getStore({ name: "deploy-kits", consistency: "strong" });
}
function originOk(req) {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  try {
    const o = new URL(origin);
    const host = new URL(req.url).hostname;
    return o.hostname === host || /(^|\.)firstdeploy\.ai$/i.test(o.hostname) || /\.netlify\.app$/i.test(o.hostname);
  } catch {
    return false;
  }
}
var deploy_generate_default = async (req, context) => {
  const t0 = Date.now();
  try {
    if (req.method !== "POST") return errRes(new DeployError(405, "Method not allowed.", "method"));
    const bodyText = await req.text();
    if (bodyText.length > 8192) return errRes(new DeployError(413, "Request too large.", "body_too_large"));
    let body;
    try {
      body = JSON.parse(bodyText || "{}");
    } catch {
      return errRes(new DeployError(400, "Request body must be JSON.", "bad_json"));
    }
    if (body.company_website) return errRes(new DeployError(403, "Ignored.", "honeypot"));
    const wantToken = process.env.DEPLOY_TEST_TOKEN || "";
    if (wantToken && req.headers.get("x-deploy-token") !== wantToken)
      return new Response(JSON.stringify({ error: "This internal test endpoint needs a token.", code: "needs_token", needsToken: true }), { status: 401, headers: JSON_H });
    if (!originOk(req)) return errRes(new DeployError(403, "Cross-origin generation is not allowed.", "origin"));
    const url = validateBusinessUrl(body.url);
    const kits = store();
    const ip = clientIp(req, context);
    const urlKey = cacheKeyFor(url.toString());
    try {
      const cached = await kits.get(urlKey, { type: "json" });
      if (cached?.id && Date.now() - (cached.ts || 0) < 24 * 3600 * 1e3) {
        const kit = await kits.get(cached.id, { type: "json" });
        if (cachedKitUsable(kit))
          return Response.json({ id: kit.id, previewUrl: `/deploy/preview/${kit.id}`, kit, timings: kit.timings, cached: true }, { headers: JSON_H });
      }
    } catch {
    }
    const perHour = Number(process.env.DEPLOY_RATE_GENERATE_PER_HOUR) || CAPS.generatePerIpPerHour;
    const dayCap = Number(process.env.DEPLOY_DAILY_CAP) || CAPS.dailyGenerateCap;
    const rl = await rateLimit(kits, "generate", ip, perHour, 3600 * 1e3);
    if (!rl.ok)
      return new Response(JSON.stringify({ error: "Too many runs from this connection. Please wait a bit and try again.", code: "rate_limited", retryAfterMs: rl.resetAt - Date.now() }), { status: 429, headers: { ...JSON_H, "retry-after": String(Math.ceil((rl.resetAt - Date.now()) / 1e3)) } });
    const rlDay = await rateLimit(kits, "generate-day", ip, dayCap, 24 * 3600 * 1e3);
    if (!rlDay.ok)
      return new Response(JSON.stringify({ error: "Daily test-run limit reached. Please try again tomorrow.", code: "daily_cap" }), { status: 429, headers: JSON_H });
    const jobId = `job_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const token = crypto.randomUUID();
    const record = { status: "pending", stage: "Reading your site\u2026", url: url.toString(), token, ts: Date.now() };
    await kits.setJSON(jobKey(jobId), record);
    let triggered = false;
    try {
      const bgUrl = new URL("/.netlify/functions/deploy-generate-background", req.url);
      const r = await fetch(bgUrl, {
        method: "POST",
        headers: { "content-type": "application/json", "x-job-token": token },
        body: JSON.stringify({ jobId })
      });
      triggered = r.ok || r.status === 202;
      if (!triggered) console.error(`deploy-generate: background trigger returned ${r.status} for job ${jobId} \u2014 running inline`);
    } catch (e) {
      console.error(`deploy-generate: background trigger failed for job ${jobId} (${String(e?.message || e).slice(0, 120)}) \u2014 running inline`);
    }
    if (!triggered) {
      try {
        const cfg = xaiConfig();
        const { kit, timings } = await runGeneration({ url, store: kits, llmFn: generateKitWithLlm, llmCfg: cfg, startedAt: t0 });
        await kits.setJSON(jobKey(jobId), { ...record, status: "done", id: kit.id, previewUrl: `/deploy/preview/${kit.id}`, timings, kit, ts: Date.now() }).catch(() => {
        });
        return Response.json({ id: kit.id, previewUrl: `/deploy/preview/${kit.id}`, kit, timings, cached: false, jobId }, { headers: JSON_H });
      } catch (e) {
        await kits.setJSON(jobKey(jobId), { ...record, status: "error", code: e?.code || "internal", error: e?.message || "Generation failed.", needs: e?.needs, missing: e?.missing, found: e?.found, ts: Date.now() }).catch(() => {
        });
        if (e instanceof DeployError && e.code === "site_unreadable")
          return new Response(JSON.stringify({ error: e.message, code: e.code, needs: e.needs, missing: e.missing, found: e.found, jobId }), { status: 422, headers: JSON_H });
        throw e;
      }
    }
    return Response.json(
      { jobId, status: "pending", stage: "Reading your site\u2026", statusUrl: `/api/deploy/status/${jobId}` },
      { status: 202, headers: JSON_H }
    );
  } catch (e) {
    if (!(e instanceof DeployError)) console.error("deploy-generate:", String(e?.message || e).slice(0, 200));
    return errRes(e);
  }
};
var config = { path: "/api/deploy/generate", method: ["POST"], timeout: 60 };
export {
  config,
  deploy_generate_default as default
};

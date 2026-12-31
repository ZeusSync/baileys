"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.executeWMexQuery = void 0;
const boom_1 = require("@hapi/boom");
const WABinary_1 = require("../WABinary");
const mex_argo_1 = require("./mex-argo");
const wMexQuery = (variables, queryId, query, generateMessageTag) => {
    return query({
        tag: 'iq',
        attrs: {
            id: generateMessageTag(),
            type: 'get',
            to: WABinary_1.S_WHATSAPP_NET,
            xmlns: 'w:mex'
        },
        content: [
            {
                tag: 'query',
                attrs: { query_id: queryId },
                content: Buffer.from(JSON.stringify({ variables }), 'utf-8')
            }
        ]
    });
};
const executeWMexQuery = async (variables, queryId, dataPath, query, generateMessageTag) => {
    const result = await wMexQuery(variables, queryId, query, generateMessageTag);
    const child = (0, WABinary_1.getBinaryNodeChild)(result, 'result');
    if (child?.content) {
        // Under an Android identity WhatsApp answers w:mex queries with Argo
        // binary payloads instead of JSON; decode those before parsing.
        const isArgo = child.attrs?.format === 'argo' || (0, mex_argo_1.isBinaryArgoPayload)(child.content);
        let data;
        if (isArgo) {
            if (!(child.content instanceof Uint8Array)) {
                throw new boom_1.Boom('Expected binary content in Argo MEX reply', { statusCode: 502, data: result });
            }
            let decoded;
            try {
                decoded = (0, mex_argo_1.decodeMexArgo)(child.content, queryId);
            }
            catch (err) {
                throw new boom_1.Boom(`Failed to decode Argo MEX reply: ${err.message}`, {
                    statusCode: 502,
                    data: result
                });
            }
            if (!decoded.hasEnvelope && decoded.errors.length === 0) {
                throw new boom_1.Boom('Argo MEX reply has no GraphQL data envelope', { statusCode: 502, data: result });
            }
            data = decoded;
        }
        else {
            data = JSON.parse(child.content.toString());
        }
        if (data.errors && data.errors.length > 0) {
            const errorMessages = data.errors.map((err) => err.message || 'Unknown error').join(', ');
            const firstError = data.errors[0];
            const errorCode = firstError.extensions?.error_code || 400;
            throw new boom_1.Boom(`GraphQL server error: ${errorMessages}`, { statusCode: errorCode, data: firstError });
        }
        const response = dataPath ? data?.data?.[dataPath] : data?.data;
        if (typeof response !== 'undefined' && response !== null) {
            return response;
        }
        const action = (dataPath || '').startsWith('xwa2_')
            ? dataPath.substring(5).replace(/_/g, ' ')
            : dataPath?.replace(/_/g, ' ');
        throw new boom_1.Boom(`Failed to ${action || 'execute WhatsApp query'}: server returned null response.`, {
            statusCode: 400,
            data: {
                queryId,
                dataPath,
                variables,
                response,
                graphqlData: data
            }
        });
    }
    const action = (dataPath || '').startsWith('xwa2_')
        ? dataPath.substring(5).replace(/_/g, ' ')
        : dataPath?.replace(/_/g, ' ');
    throw new boom_1.Boom(`Failed to ${action || 'execute WhatsApp query'}: unexpected response structure.`, {
        statusCode: 400,
        data: {
            queryId,
            dataPath,
            variables,
            result
        }
    });
};
exports.executeWMexQuery = executeWMexQuery;

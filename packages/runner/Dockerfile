ARG BASE
ARG NODE=node:26-slim
FROM ${NODE} AS node
RUN mkdir /deps && ldd /usr/local/bin/node | awk '/libatomic/ { print $3 }' | xargs -r -I{} cp -L {} /deps/

FROM ${BASE}
ARG RUN_AS=root
USER root
COPY --from=node /usr/local/bin/node /opt/ponton/bin/node
COPY --from=node /deps/ /opt/ponton/lib/
RUN if [ -f /etc/alpine-release ]; then apk add --no-cache bash libstdc++; fi; \
    /opt/ponton/bin/node -v >/dev/null 2>&1 || cp /opt/ponton/lib/* /usr/lib/; \
    /opt/ponton/bin/node -v
COPY runner/entry.ts runner/package.json /opt/ponton/packages/runner/
COPY sdk /opt/ponton/packages/sdk
COPY recipes /opt/ponton/packages/recipes
USER ${RUN_AS}

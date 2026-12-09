ARG BASE
ARG NODE=node:24-slim
FROM ${NODE} AS node

FROM ${BASE}
ARG RUN_AS=root
USER root
RUN if [ -f /etc/alpine-release ]; then apk add --no-cache bash libstdc++; fi
COPY --from=node /usr/local/bin/node /opt/ponton/bin/node
COPY entry.ts package.json /opt/ponton/job/
COPY sdk /opt/ponton/job/sdk
USER ${RUN_AS}

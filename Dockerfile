FROM node:22-slim
ENV NODE_ENV=production HOST=0.0.0.0 SIDQ_MODE=production SIDQ_DATABASE=/data/sidq.db
WORKDIR /srv/sidq
COPY package.json index.html staff.html resident.html ./
COPY core core
COPY app app
COPY server server
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD ["node", "-e", "fetch('http://127.0.0.1:3000/readyz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "--disable-warning=ExperimentalWarning", "server/server.js"]

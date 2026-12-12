FROM node:22-alpine AS frontend
WORKDIR /src/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS backend
WORKDIR /src
COPY backend/ ./backend/
RUN dotnet publish backend/CaptionExtracter.csproj -c Release -o /app

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS api
WORKDIR /app
COPY --from=backend /app .
RUN mkdir -p /app/.data && chown -R $APP_UID /app/.data
USER $APP_UID
EXPOSE 8080
ENTRYPOINT ["dotnet", "CaptionExtracter.dll"]

FROM nginx:alpine AS web
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=frontend /src/frontend/dist /usr/share/nginx/html
EXPOSE 80

# 單一容器同時提供網站與 API。Compose 會分別建置 api 和 web。
FROM api AS production
COPY --from=frontend /src/frontend/dist /app/wwwroot
ENV ASPNETCORE_ENVIRONMENT=Production
EXPOSE 8080

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src

COPY Gastos.slnx ./
COPY src/Gastos.Domain/Gastos.Domain.csproj src/Gastos.Domain/
COPY src/Gastos.Application/Gastos.Application.csproj src/Gastos.Application/
COPY src/Gastos.Infrastructure/Gastos.Infrastructure.csproj src/Gastos.Infrastructure/
COPY src/Gastos.Api/Gastos.Api.csproj src/Gastos.Api/

RUN dotnet restore src/Gastos.Api/Gastos.Api.csproj

COPY src/ src/
RUN dotnet publish src/Gastos.Api/Gastos.Api.csproj -c Release -o /app/publish /p:UseAppHost=false

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app
ARG APP_VERSION=dev
ARG APP_COMMIT=local
ARG APP_BUILT_AT=""
COPY --from=build /app/publish .
ENV ASPNETCORE_URLS=http://+:8080 \
    APP_VERSION=$APP_VERSION \
    APP_COMMIT=$APP_COMMIT \
    APP_BUILT_AT=$APP_BUILT_AT
EXPOSE 8080
USER $APP_UID
ENTRYPOINT ["dotnet", "Gastos.Api.dll"]

FROM python:3.14-slim
WORKDIR /opt/nexus
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && mkdir /store && chown 10001 /store
COPY sales.py agent.py conversation.py app.py campaign.py access.py workflow.py market.py service.py inputs.py engine.py evaluate.py ./
COPY data/*.json data/*.csv ./data/
COPY dist ./dist
ENV NEXUS_TEAM=1 NEXUS_USERS=/store/team.private NEXUS_DB=/store/nexus.db PYTHONDONTWRITEBYTECODE=1
USER 10001
CMD ["python","-m","uvicorn","app:app","--host","0.0.0.0","--port","8790","--no-access-log"]

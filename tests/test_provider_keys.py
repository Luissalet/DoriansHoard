"""A provider's stored key belongs to the destination it was given for."""
from datetime import date

import pytest

from selfhoard.providers import ProviderManager, ProviderInput
from selfhoard.store import DomainError


@pytest.fixture
def manager(tmp_path, monkeypatch):
    monkeypatch.setattr(ProviderManager, 'protect', staticmethod(lambda value: value.encode() if value else None))
    monkeypatch.setattr(ProviderManager, 'unprotect', staticmethod(lambda value: bytes(value).decode() if value else ''))
    return ProviderManager(tmp_path / 'providers.db')


def cloud(kind, **extra):
    base = {'openai': 'https://api.openai.com', 'anthropic': 'https://api.anthropic.com'}[kind]
    return ProviderInput(name='Cloud', kind=kind, model='synthetic-model', base_url=base, price_per_million=1.0,
                         price_verified_on=date.today().isoformat(), **extra)


def test_changing_the_cloud_destination_needs_a_new_key(manager):
    saved = manager.save(cloud('openai', api_key='synthetic-key-one'))
    with pytest.raises(DomainError) as error:
        manager.save(cloud('anthropic'), saved['id'])
    assert error.value.code == 'provider_key_required'
    manager.set_policy(False)
    _, key, _ = manager.authorize(saved['id'], 4000)
    assert key == 'synthetic-key-one'                       # the refused edit changed nothing
    moved = manager.save(cloud('anthropic', api_key='synthetic-key-two'), saved['id'])
    assert moved['has_key'] and manager.authorize(saved['id'], 4000)[1] == 'synthetic-key-two'


def test_a_rename_on_the_same_destination_keeps_its_key(manager):
    saved = manager.save(cloud('openai', api_key='synthetic-key-one'))
    renamed = manager.save(cloud('openai').model_copy(update={'name': 'Renamed'}), saved['id'])
    assert renamed['has_key']
    manager.set_policy(False)
    assert manager.authorize(saved['id'], 4000)[1] == 'synthetic-key-one'


def test_a_cloud_provider_turned_local_drops_its_key(manager):
    saved = manager.save(cloud('openai', api_key='synthetic-key-one'))
    local = manager.save(ProviderInput(name='Local', model='synthetic-local'), saved['id'])
    assert local['has_key'] is False

@pytest.mark.skipif(__import__("os").name != "nt", reason="the operating system protection is a Windows service")
def test_a_key_saved_with_the_os_protection_reads_back_whole(tmp_path):
    real = ProviderManager(tmp_path / "providers.db")             # no fakes: the system's own protection, a synthetic key
    saved = real.save(cloud("openai", api_key="synthetic-key-not-real-0123456789"))
    assert saved["has_key"]
    real.set_policy(False)
    _, key, _ = real.authorize(saved["id"], 4000)
    assert key == "synthetic-key-not-real-0123456789"

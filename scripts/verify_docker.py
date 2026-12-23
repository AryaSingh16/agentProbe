import httpx


def main():
    client = httpx.Client(timeout=15.0)

    # 1. Check Web & Security Headers
    r_web = client.get('http://localhost:3000')
    print('Web Frontend (http://localhost:3000):', r_web.status_code)
    assert r_web.status_code == 200
    headers = {k.lower(): v for k, v in r_web.headers.items()}
    for required in ('content-security-policy', 'x-content-type-options', 'x-frame-options', 'referrer-policy', 'permissions-policy'):
        assert required in headers, f'Missing security header: {required}'
    print('Security headers present:', sorted(k for k in headers if k in (
        'content-security-policy', 'x-content-type-options', 'x-frame-options', 'referrer-policy', 'permissions-policy'
    )))

    # 2. Check API Health via Proxy
    r_health = client.get('http://localhost:3000/api/health')
    print('API Health via Proxy:', r_health.status_code, r_health.json().get('status'))
    assert r_health.status_code == 200

    # 3. Baseline Run via Web Nginx Proxy (http://localhost:3000/api/runs)
    r_base = client.post('http://localhost:3000/api/runs', json={
        'scenario_id': 'bad_deploy',
        'agent_type': 'robust',
        'fault_intensity': 0,
        'seed': 42
    })
    assert r_base.status_code == 200
    base_data = r_base.json()
    print('Baseline Run via Proxy:', base_data['id'], base_data['grader_result']['verdict'])
    assert base_data['grader_result']['verdict'] == 'PASSED'

    # 4. Faulted Run via Web Nginx Proxy
    r_fault = client.post('http://localhost:3000/api/runs', json={
        'scenario_id': 'bad_deploy',
        'agent_type': 'naive',
        'fault_type': 'timeout',
        'fault_intensity': 2,
        'seed': 42
    })
    assert r_fault.status_code == 200
    fault_data = r_fault.json()
    run_id = fault_data['id']
    print('Faulted Run via Proxy:', run_id, fault_data['grader_result']['verdict'], fault_data['grader_result']['failure_class'])
    assert fault_data['grader_result']['verdict'] != 'PASSED'

    # 5. Shrink via Web Nginx Proxy
    r_shrink = client.post(f'http://localhost:3000/api/shrink/{run_id}?max_reruns=15')
    assert r_shrink.status_code == 200
    shrink_data = r_shrink.json()
    print(f'Shrink Minimal Faults via Proxy: {shrink_data["minimal_fault_count"]} (Original: {shrink_data["original_fault_count"]})')
    assert shrink_data['minimal_fault_count'] <= shrink_data['original_fault_count']

    # 6. Harden via Web Nginx Proxy
    r_harden = client.post(f'http://localhost:3000/api/harden/{run_id}')
    assert r_harden.status_code == 200
    harden_data = r_harden.json()
    print(f'Hardened Re-run Verdict via Proxy: {harden_data["re_run_verdict"]}, Fixed: {harden_data["fixed_failures"]}')
    assert harden_data['re_run_verdict'] == 'PASSED'

    print('\n>>> ALL DOCKER COMPOSE INTEGRATION TESTS PASSED! <<<')


if __name__ == '__main__':
    main()
